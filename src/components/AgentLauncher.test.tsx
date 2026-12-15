import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// An in-memory stand-in for the Tauri store plugin, shared by every hook call.
const data = new Map<string, unknown>();
vi.mock("@tauri-apps/plugin-store", () => ({
  load: async () => ({
    get: async (k: string) => data.get(k),
    set: async (k: string, v: unknown) => void data.set(k, v),
  }),
}));

const BUILTIN = { id: "claude", name: "Claude Code", command: "claude", description: "" };
const CUSTOM = { id: "custom-1", name: "My agent", command: "my-agent --go", description: "" };
let installed: Record<string, boolean> = {};

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args?: { command: string }) => {
    if (cmd === "list_agents") return [BUILTIN];
    if (cmd === "check_agent_installed") return installed[args!.command] ?? true;
    throw new Error(`unexpected command ${cmd}`);
  },
}));

import { AgentLauncher } from "./AgentLauncher";

async function renderLauncher() {
  const onLaunch = vi.fn();
  render(<AgentLauncher onLaunch={onLaunch} onManage={() => {}} />);
  await screen.findByText("Claude Code");
  return onLaunch;
}

function row(name: string) {
  return screen.getByText(name).closest("li") as HTMLElement;
}

describe("AgentLauncher trust gate", () => {
  beforeEach(() => {
    data.clear();
    installed = {};
    vi.resetModules();
  });
  afterEach(cleanup);

  it("launches a built-in agent straight away", async () => {
    const onLaunch = await renderLauncher();
    await userEvent.click(within(row("Claude Code")).getByRole("button", { name: "Launch" }));
    expect(onLaunch).toHaveBeenCalledWith(BUILTIN);
  });

  it("asks before the first run of a custom agent, and shows the command", async () => {
    data.set("customAgents", [CUSTOM]);
    const onLaunch = await renderLauncher();
    await screen.findByText("My agent");
    await userEvent.click(within(row("My agent")).getByRole("button", { name: "Launch" }));
    expect(onLaunch).not.toHaveBeenCalled();
    expect(screen.getByText("my-agent --go")).toBeInTheDocument();
  });

  it("does not launch or trust on Cancel", async () => {
    data.set("customAgents", [CUSTOM]);
    const onLaunch = await renderLauncher();
    await screen.findByText("My agent");
    await userEvent.click(within(row("My agent")).getByRole("button", { name: "Launch" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onLaunch).not.toHaveBeenCalled();
    expect(data.get("trustedAgentIds")).toBeUndefined();
    expect(screen.queryByText("my-agent --go")).not.toBeInTheDocument();
  });

  it("Trust & Run launches once and remembers the choice", async () => {
    data.set("customAgents", [CUSTOM]);
    const onLaunch = await renderLauncher();
    await screen.findByText("My agent");
    await userEvent.click(within(row("My agent")).getByRole("button", { name: "Launch" }));
    await userEvent.click(screen.getByRole("button", { name: /Trust/ }));
    await waitFor(() => expect(onLaunch).toHaveBeenCalledWith(CUSTOM));
    expect(data.get("trustedAgentIds")).toEqual(["custom-1"]);

    // The second launch needs no dialog.
    await userEvent.click(within(row("My agent")).getByRole("button", { name: "Launch" }));
    expect(onLaunch).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: /Trust/ })).not.toBeInTheDocument();
  });

  it("an agent trusted in an earlier session launches without a dialog", async () => {
    data.set("customAgents", [CUSTOM]);
    data.set("trustedAgentIds", ["custom-1"]);
    const onLaunch = await renderLauncher();
    await screen.findByText("My agent");
    await waitFor(() => expect(row("My agent")).toBeInTheDocument());
    await userEvent.click(within(row("My agent")).getByRole("button", { name: "Launch" }));
    expect(onLaunch).toHaveBeenCalledWith(CUSTOM);
  });

  it("a missing program is flagged and cannot be launched", async () => {
    installed = { claude: false };
    await renderLauncher();
    await screen.findByText("not found");
    expect(within(row("Claude Code")).getByRole("button", { name: "Launch" })).toBeDisabled();
  });
});
