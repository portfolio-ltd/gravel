from pydantic_settings import BaseSettings


class RuntimeConfig(BaseSettings):
    """Runner settings. `gravel work` fills in the connection and identity after it
    registers; the rest can be set with GRAVEL_* environment variables."""
    api_base_url: str = "http://127.0.0.1:47810"
    engineer_id: str = ""
    runtime_id: str = ""
    runtime_token: str = ""
    model_provider: str = "anthropic"
    model_name: str = "claude-opus-5-5"
    poll_interval_seconds: int = 5
    heartbeat_interval_seconds: int = 60
    workspace_dir: str = ""
    executor: str = "claude-code"  # claude-code | codex
    claude_command: str = "claude"
    codex_command: str = "codex"
    codex_sandbox: str = "workspace-write"  # `codex exec --sandbox`; network stays off inside it
    codex_args: str = ""  # extra `codex exec` flags, shell-quoted
    claude_max_turns: int = 0  # 0 = no turn limit (the 60-minute timeout still applies)
    claude_subagents: bool = True  # pass the bundle's subagents (.gravel/claude/agents.json)
    claude_test_gate: bool = True  # run the project's tests before a code-writing run finishes
    github_token: str = ""
    git_ssh: bool = False  # clone GitHub repos over SSH (your own keys) instead of HTTPS

    # model_provider / model_name are ours; pydantic would warn about its own "model_" prefix
    model_config = {"env_prefix": "GRAVEL_", "protected_namespaces": ()}


config = RuntimeConfig()
