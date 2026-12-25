import { describe, it, expect } from "vitest"
import { columnLabel, reorderRequests } from "./board"

const card = (id: string, project_id: string) => ({ id, project_id })

describe("columnLabel", () => {
  it("spells a status lane the app's way, whatever the API sent", () => {
    expect(columnLabel({ key: "status:in_progress", label: "In Progress", status: "in_progress" })).toBe("In progress")
    expect(columnLabel({ key: "status:done", label: "Done", status: "done" })).toBe("Done")
  })
  it("keeps the workflow's name for a stage lane", () => {
    expect(columnLabel({ key: "stage:1", label: "Technical plan", status: null })).toBe("Technical plan")
  })
  it("falls back to the label, then the key", () => {
    expect(columnLabel({ key: "status:archived", label: "Archived", status: "archived" })).toBe("Archived")
    expect(columnLabel({ key: "stage:2", label: null, status: null })).toBe("stage:2")
  })
})

describe("reorderRequests", () => {
  it("returns nothing when the card did not move or is not in the lane", () => {
    const lane = [card("a", "p1"), card("b", "p1")]
    expect(reorderRequests(lane, "a", "a")).toBeNull()
    expect(reorderRequests(lane, "x", "a")).toBeNull()
    expect(reorderRequests(lane, "a", "x")).toBeNull()
    expect(reorderRequests([], "a", "b")).toBeNull()
  })

  it("moves a card down to the place of the card it was dropped on", () => {
    const lane = [card("a", "p1"), card("b", "p1"), card("c", "p1")]
    expect(reorderRequests(lane, "a", "c")).toEqual([
      { projectId: "p1", items: [{ id: "b", position: 0 }, { id: "c", position: 1 }, { id: "a", position: 2 }] },
    ])
  })

  it("moves a card up to the place of the card it was dropped on", () => {
    const lane = [card("a", "p1"), card("b", "p1"), card("c", "p1")]
    expect(reorderRequests(lane, "c", "a")).toEqual([
      { projectId: "p1", items: [{ id: "c", position: 0 }, { id: "a", position: 1 }, { id: "b", position: 2 }] },
    ])
  })

  it("sends each project its own cards, with the position each holds in the shared lane", () => {
    // All-projects board: a lane mixes projects
    const lane = [card("a1", "A"), card("b1", "B"), card("a2", "A"), card("c1", "C"), card("b2", "B")]
    const requests = reorderRequests(lane, "b2", "a1")
    // New lane order: b2, a1, b1, a2, c1
    expect(requests).toEqual([
      { projectId: "B", items: [{ id: "b2", position: 0 }, { id: "b1", position: 2 }] },
      { projectId: "A", items: [{ id: "a1", position: 1 }, { id: "a2", position: 3 }] },
      { projectId: "C", items: [{ id: "c1", position: 4 }] },
    ])
  })

  it("never puts a card in another project's request, and gives every card one position", () => {
    const lane = [card("a1", "A"), card("b1", "B"), card("a2", "A"), card("b2", "B")]
    const requests = reorderRequests(lane, "a1", "b2")!
    for (const request of requests) {
      for (const item of request.items) {
        expect(lane.find((c) => c.id === item.id)?.project_id).toBe(request.projectId)
      }
    }
    const positions = requests.flatMap((r) => r.items.map((i) => i.position)).sort()
    expect(positions).toEqual([0, 1, 2, 3])
  })

  it("does not change the lane it was given", () => {
    const lane = [card("a", "p1"), card("b", "p1")]
    reorderRequests(lane, "a", "b")
    expect(lane.map((c) => c.id)).toEqual(["a", "b"])
  })
})
