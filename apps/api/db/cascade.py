"""ON DELETE for SQLite.

The tables declare what happens to rows that point at a deleted row
(`ondelete="CASCADE"` / `"SET NULL"`), but SQLite only acts on that with
`PRAGMA foreign_keys=ON`, which Gravel never set. Turning the pragma on now
would be risky for databases already in use: Alembic's batch migrations drop
and re-create tables, and a `DROP TABLE` with the pragma on cascades.

So the same rules are applied here, in the session: whenever a row is deleted
through the ORM, the rows that reference it are deleted or have the reference
cleared, as the schema says. Relationships that already cascade in the ORM are
left to the ORM.
"""
from sqlalchemy import Table, delete, event, select, update
from sqlalchemy.orm import Session, object_mapper

from db.base import Base


def _orm_cascaded(mapper) -> set[str]:
    """Child tables the ORM already deletes (or unlinks) for this parent."""
    tables: set[str] = set()
    for rel in mapper.relationships:
        if rel.cascade.delete:
            tables.add(rel.mapper.local_table.name)
        if rel.secondary is not None:
            tables.add(rel.secondary.name)
    return tables


def _referencing(parent: Table):
    for table in Base.metadata.sorted_tables:
        for fk in table.foreign_keys:
            if fk.column.table is parent and fk.ondelete in ("CASCADE", "SET NULL"):
                yield table, fk.parent, fk.ondelete


def apply(connection, parent: Table, ids: list[str], skip: frozenset[str] = frozenset(),
          pending: dict[str, set] | None = None) -> None:
    """Apply the schema's ON DELETE actions for `ids` of `parent`, which are about to go.

    `pending` holds, per table, the rows this session is deleting itself: those are
    left to the ORM (deleting them here first would make its own DELETE match nothing).
    """
    if not ids:
        return
    pending = pending or {}
    for table, column, action in _referencing(parent):
        if table.name in skip:
            continue
        if action == "SET NULL":
            connection.execute(update(table).where(column.in_(ids)).values({column.name: None}))
            continue
        keys = list(table.primary_key.columns)
        condition = column.in_(ids)
        if len(keys) == 1:
            own = pending.get(table.name)
            if own:
                condition = condition & keys[0].not_in(own)
            if table is not parent:
                child_ids = list(connection.execute(select(keys[0]).where(condition)).scalars())
                apply(connection, table, child_ids, pending=pending)
        connection.execute(delete(table).where(condition))


@event.listens_for(Session, "before_flush")
def _on_flush(session: Session, flush_context, instances) -> None:
    deleted = []
    pending: dict[str, set] = {}
    for obj in session.deleted:
        mapper = object_mapper(obj)
        if len(mapper.local_table.primary_key.columns) != 1:
            continue
        ident = mapper.primary_key_from_instance(obj)[0]
        if ident is not None:
            deleted.append((mapper, ident))
            pending.setdefault(mapper.local_table.name, set()).add(ident)
    for mapper, ident in deleted:
        apply(session.connection(), mapper.local_table, [ident], frozenset(_orm_cascaded(mapper)), pending)


def clear_dangling(connection) -> int:
    """References left behind by deletes made before this module existed: where the
    schema says SET NULL and the row pointed at is gone, clear the reference.
    (Leftover rows the schema would have deleted are unreachable and stay.)"""
    cleared = 0
    for parent in Base.metadata.sorted_tables:
        keys = list(parent.primary_key.columns)
        if len(keys) != 1:
            continue
        for table, column, action in _referencing(parent):
            if action != "SET NULL":
                continue
            result = connection.execute(
                update(table).where(column.is_not(None), column.not_in(select(keys[0]))).values({column.name: None})
            )
            cleared += result.rowcount or 0
    return cleared
