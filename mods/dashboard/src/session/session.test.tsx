/**
 * Copyright (C) 2025 by Fonoster Inc (https://fonoster.com)
 * http://github.com/fonoster/fonoster
 *
 * This file is part of Fonoster
 *
 * Licensed under the MIT License (the "License");
 * you may not use this file except in compliance with
 * the License. You may obtain a copy of the License at
 *
 *    https://opensource.org/licenses/MIT
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { formatStarted } from "~/calls/format";
import { toast } from "~/components/ui/sonner";
import { WorkspaceProvider } from "~/lib/workspace";
import { fakeAuth, renderScreen } from "~/test/render";
import { testWorkspace } from "~/test/workspace";
import { CallsScreen, AppsScreen } from ".";
import { SessionApiProvider } from "./api";

import { describeMessage } from "./calls";
import { createMockSessionApi } from "./mock-api";
import { validateApp } from "./apps";
import VendorKeysScreen from "./vendor-keys";
import WebhooksScreen, { validateWebhook } from "./webhooks";

function render(element: ReactElement, path: string, route: string) {
  const api = createMockSessionApi();
  return {
    api,
    ...renderScreen(
      <SessionApiProvider value={api}>{element}</SessionApiProvider>,
      { path, route }
    )
  };
}

/** A signed-in session whose SDK lists these catalog items (the app page's speech pickers). */
const withCatalog = (items: unknown[] = []) =>
  fakeAuth({
    status: "signedIn",
    sdk: {
      ...fakeAuth().sdk,
      providers: { listCatalog: vi.fn().mockResolvedValue({ items }) }
    } as never
  });

const apps = (
  route: string,
  api = createMockSessionApi(),
  catalogItems: unknown[] = []
) => ({
  api,
  ...renderScreen(
    <WorkspaceProvider value={testWorkspace}>
      <SessionApiProvider value={api}>
        <AppsScreen />
      </SessionApiProvider>
    </WorkspaceProvider>,
    {
      path: "/w/:workspaceRef/apps/*",
      route,
      auth: withCatalog(catalogItems)
    }
  )
});

/** The mock workspace plus an Autopilot agent (agents belong under Agents). */
async function withAgent() {
  const api = createMockSessionApi();
  await api.saveApp({
    ref: "",
    name: "Receptionist agent",
    type: "AUTOPILOT",
    url: "",
    protocol: "fonoster",
    speech: { voice: "", language: "" },
    audio: "pcm16-16000",
    fallback: {},
    listeners: [],
    recording: ""
  });
  return api;
}

describe("apps", () => {
  it("lists only apps, with readable protocol names", async () => {
    apps("/w/ws-1/apps", await withAgent());
    expect(
      await screen.findByRole("heading", { name: "Apps" })
    ).toBeInTheDocument();
    expect(await screen.findByText("Support line")).toBeInTheDocument();
    expect(screen.getByText("Pipecat bot")).toBeInTheDocument();
    expect(screen.queryByText("Receptionist agent")).not.toBeInTheDocument();
    expect(screen.getByText("Fonoster")).toBeInTheDocument();
    expect(screen.getByText("Twilio")).toBeInTheDocument();
    expect(screen.queryByText("twilio")).not.toBeInTheDocument();
    expect(screen.queryByText("fonoster")).not.toBeInTheDocument();
  });

  it("warns about deprecated catalog items and names the apps that use them", async () => {
    apps("/w/ws-1/apps");
    expect(
      await screen.findByText(
        "The model deepgram/nova-2 is deprecated and will be retired on 2027-01-31. Use deepgram/nova-3 instead."
      )
    ).toBeInTheDocument();
    expect(screen.getByText("Used by: Support line.")).toBeInTheDocument();
  });

  it("creates an app in a dialog, then opens it and shows its secret once", async () => {
    const { user, api } = apps("/w/ws-1/apps");
    await user.click(await screen.findByRole("button", { name: /Create app/ }));
    const dialog = await screen.findByRole("dialog", { name: "New app" });
    // No agent choice here: agents are created under Agents.
    expect(within(dialog).queryByLabelText("Type")).not.toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "Create app" })
    );
    expect(within(dialog).getByText("Enter a name")).toBeVisible();
    await user.type(within(dialog).getByLabelText("Name"), "Bot");
    await user.type(within(dialog).getByLabelText("URL"), "http://bot");
    await user.click(
      within(dialog).getByRole("button", { name: "Create app" })
    );
    expect(
      within(dialog).getByText("Must start with ws:// or wss://")
    ).toBeVisible();
    await user.clear(within(dialog).getByLabelText("URL"));
    await user.type(
      within(dialog).getByLabelText("URL"),
      "wss://bot.example.com"
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Create app" })
    );
    // The new app's page opens behind its signing secret, shown once.
    const secret = await screen.findByRole("dialog", {
      name: "Save your signing secret"
    });
    expect(within(secret).getByLabelText("Signing secret")).toBeInTheDocument();
    await user.click(within(secret).getByLabelText("I've saved it"));
    await user.click(within(secret).getByRole("button", { name: "Done" }));
    expect(
      await screen.findByRole("heading", { name: "Bot" })
    ).toBeInTheDocument();
    const saved = (await api.listApps()).find((a) => a.name === "Bot");
    expect(saved).toMatchObject({
      type: "STREAM",
      url: "wss://bot.example.com",
      protocol: "fonoster"
    });
  });

  it("drops a new app's secret from the history entry once it is shown", async () => {
    // What a reload or Back/Forward would bring back: this history entry's state.
    function HistoryState() {
      return (
        <div data-testid="history-state">
          {JSON.stringify(useLocation().state ?? null)}
        </div>
      );
    }
    const { user } = renderScreen(
      <WorkspaceProvider value={testWorkspace}>
        <SessionApiProvider value={createMockSessionApi()}>
          <AppsScreen />
          <HistoryState />
        </SessionApiProvider>
      </WorkspaceProvider>,
      {
        path: "/w/:workspaceRef/apps/*",
        route: "/w/ws-1/apps",
        auth: withCatalog()
      }
    );
    await user.click(await screen.findByRole("button", { name: /Create app/ }));
    const create = await screen.findByRole("dialog", { name: "New app" });
    await user.type(within(create).getByLabelText("Name"), "Bot");
    await user.type(
      within(create).getByLabelText("URL"),
      "wss://bot.example.com"
    );
    await user.click(
      within(create).getByRole("button", { name: "Create app" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Save your signing secret"
    });
    const shown = within(dialog).getByLabelText("Signing secret", {
      exact: true
    }).textContent;
    expect(shown).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId("history-state")).toHaveTextContent("null")
    );
    // Still shown until Done, from the page's own copy.
    expect(
      within(dialog).getByLabelText("Signing secret", { exact: true })
    ).toHaveTextContent(shown!);
  });

  it("offers the protocols in plain words; audio format only for Fonoster", async () => {
    const { user } = apps("/w/ws-1/apps/new");
    const dialog = await screen.findByRole("dialog", { name: "New app" });
    expect(within(dialog).getByLabelText("Audio format")).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText("Protocol"));
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent)
    ).toEqual(["Fonoster", "Twilio"]);
    await user.click(screen.getByRole("option", { name: "Twilio" }));
    expect(
      within(dialog).queryByLabelText("Audio format")
    ).not.toBeInTheDocument();
  });

  it("opens an app's page from its row and saves edits across its cards", async () => {
    const { user, api } = apps("/w/ws-1/apps");
    await user.click(await screen.findByText("Pipecat bot"));
    expect(
      await screen.findByRole("heading", { name: "Pipecat bot" })
    ).toBeInTheDocument();
    const name = await screen.findByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Pipecat bot v2");
    await user.click(
      await screen.findByRole("button", { name: /Add listener/ })
    );
    await user.type(screen.getByLabelText("Listener 1 URL"), "https://nope");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(
      screen.getByText("Listener URLs must start with ws:// or wss://")
    ).toBeVisible();
    expect(screen.getByText("Fix the highlighted fields before saving."));
    await user.click(screen.getByRole("button", { name: "Remove listener 1" }));
    await user.click(
      screen.getByRole("switch", { name: "Detect answering machines" })
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect(await api.getApp("pipecat-bot")).toMatchObject({
        name: "Pipecat bot v2",
        protocol: "twilio",
        amd: true
      })
    );
  });

  it("turns noise cancelling on from Call handling, with the catalog's nc providers", async () => {
    const { user, api } = apps("/w/ws-1/apps");
    await user.click(await screen.findByText("Pipecat bot"));
    await user.click(await screen.findByLabelText("Noise cancelling"));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "None",
      "ai-coustics"
    ]);
    await user.click(screen.getByRole("option", { name: "ai-coustics" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect(await api.getApp("pipecat-bot")).toMatchObject({
        filters: [{ name: "aiCoustics" }]
      })
    );
    // Back to None clears the filters.
    await user.click(await screen.findByLabelText("Noise cancelling"));
    await user.click(screen.getByRole("option", { name: "None" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect((await api.getApp("pipecat-bot"))?.filters).toEqual([])
    );
  });

  it("shows speech settings only for Fonoster apps, voice and transcriber rows", async () => {
    const { user } = apps("/w/ws-1/apps/pipecat-bot");
    // pipecat-bot speaks Twilio: its own server does speech.
    expect(
      await screen.findByRole("heading", { name: "Pipecat bot" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Speech" })).toBeNull();
    await user.click(screen.getByLabelText("Protocol"));
    await user.click(await screen.findByRole("option", { name: "Fonoster" }));
    const speech = await screen.findByRole("region", { name: "Speech" });
    expect(
      within(speech).getByRole("button", { name: /^Voice/ })
    ).toBeInTheDocument();
    expect(
      within(speech).getByRole("button", { name: /^Transcriber/ })
    ).toBeInTheDocument();
  });

  it("shows the numbers that reach an app and its recent calls", async () => {
    apps("/w/ws-1/apps/support-line");
    const reachable = await screen.findByRole("region", {
      name: "Reachable at"
    });
    expect(within(reachable).getByText("+1 809 555 0123")).toBeInTheDocument();
    expect(
      within(reachable).getByText("Trunk · Telnyx EU")
    ).toBeInTheDocument();
    // +1 809 555 0140 points nowhere, so it isn't listed.
    expect(within(reachable).queryByText("+1 809 555 0140")).toBeNull();
    const recent = screen.getByRole("region", { name: "Recent calls" });
    expect(
      within(recent).getByRole("link", { name: /\+1 555 000 1111/ })
    ).toHaveAttribute("href", "/w/ws-1/calls/room-1");
  });

  it("talks to an app from its page, listing the numbers routed to it", async () => {
    const { user } = apps("/w/ws-1/apps/support-line");
    await user.click(
      await screen.findByRole("button", { name: "Talk to app" })
    );
    const drawer = await screen.findByRole("dialog", {
      name: "Talk to Support line"
    });
    const list = within(drawer).getByRole("region", {
      name: "Call this number"
    });
    expect(within(list).getByLabelText("Telnyx US")).toHaveTextContent(
      "+18095550123"
    );
    expect(within(list).getByLabelText("Telnyx EU")).toHaveTextContent(
      "+34910555211"
    );
    expect(within(list).queryByText("+18095550140")).toBeNull();
  });

  it("says when no number is routed to the app it talks to", async () => {
    const { user } = apps("/w/ws-1/apps/pipecat-bot");
    await user.click(
      await screen.findByRole("button", { name: "Talk to app" })
    );
    const drawer = await screen.findByRole("dialog", {
      name: "Talk to Pipecat bot"
    });
    expect(
      within(drawer).getByText(
        "No phone number is linked yet. Link one to call it."
      )
    ).toBeInTheDocument();
  });

  it("deletes an app from its page behind a confirmation", async () => {
    const { user, api } = apps("/w/ws-1/apps/pipecat-bot");
    await user.click(await screen.findByRole("button", { name: "Delete app" }));
    const confirm = await screen.findByRole("dialog", {
      name: "Delete Pipecat bot?"
    });
    await user.type(within(confirm).getByLabelText(/to confirm/), "DELETE");
    await user.click(within(confirm).getByRole("button", { name: "Delete" }));
    await waitFor(async () =>
      expect(await api.getApp("pipecat-bot")).toBeUndefined()
    );
    expect(
      await screen.findByRole("heading", { name: "Apps" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Pipecat bot")).not.toBeInTheDocument();
  });

  it("rotates the secret behind a confirmation", async () => {
    const { user } = apps("/w/ws-1/apps/support-line");
    await user.click(
      await screen.findByRole("button", { name: "Rotate secret" })
    );
    const confirm = await screen.findByRole("dialog", {
      name: "Rotate the signing secret?"
    });
    expect(within(confirm).getByText(/no overlap window/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: "Rotate" }));
    expect(
      await screen.findByRole("dialog", { name: "Save your signing secret" })
    ).toBeInTheDocument();
  });

  it("sends an agent opened as an app to the agent page", async () => {
    const api = await withAgent();
    const agent = (await api.listApps()).find((a) => a.type === "AUTOPILOT")!;
    apps(`/w/ws-1/apps/${agent.ref}`, api);
    expect(await screen.findByTestId("location")).toHaveTextContent(
      `/w/ws-1/agents/${agent.ref}`
    );
  });

  it("validates apps", () => {
    const base = { name: "x", url: "wss://x", listeners: [] };
    expect(validateApp(base)).toEqual({});
    expect(
      Object.keys(validateApp({ ...base, name: "", url: "http://x" }))
    ).toEqual(["name", "url"]);
    // Agent mode checks only the call-handling fields it shows.
    expect(
      validateApp(
        { name: "", url: "", listeners: [{ url: "x", tracks: "both" }] },
        "agent"
      )
    ).toEqual({ listeners: "Listener URLs must start with ws:// or wss://" });
  });
});

describe("calls", () => {
  it("shows the record's turns and plays and downloads the recording", async () => {
    render(<CallsScreen />, "/w/:workspaceRef/calls/*", "/w/ws-1/calls/room-1");
    expect(
      await screen.findByRole("heading", {
        name: /^\+1 555 000 1111 with /
      })
    ).toBeInTheDocument();
    expect(screen.getByText("via +1 555 000 2222")).toBeInTheDocument();
    expect(screen.getByText("I want to check my balance")).toBeInTheDocument();
    // The agent's answer, its response time, the tool it called and the usage.
    expect(screen.getByText("first audio 600 ms")).toBeInTheDocument();
    expect(screen.getByText("p50 600 ms")).toBeInTheDocument();
    expect(
      within(screen.getByRole("listitem", { name: "tool call" })).getByText(
        "get_balance"
      )
    ).toBeInTheDocument();
    const usage = screen.getByRole("region", { name: "Usage" });
    expect(
      within(usage).getByText("LLM input · gpt-4o-mini")
    ).toBeInTheDocument();
    expect(within(usage).getByText("1.9K tokens")).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "In this call" })).getByText(
        "2 agent · 3 caller"
      )
    ).toBeInTheDocument();
    expect(screen.getByText("The caller hung up")).toBeInTheDocument();
    expect(await screen.findByLabelText("Call recording")).toHaveAttribute(
      "src",
      "blob:recording-room-1"
    );
    const download = screen.getByRole("link", { name: "Download" });
    expect(download).toHaveAttribute("href", "blob:recording-room-1");
    expect(download).toHaveAttribute("download", "room-1.wav");
  });

  it("flags a call that ran unfiltered, with the filter's reason", async () => {
    render(<CallsScreen />, "/w/:workspaceRef/calls/*", "/w/ws-1/calls/room-2");
    expect(await screen.findByText("room-2")).toBeInTheDocument();
    expect(screen.getByText("Unfiltered")).toBeInTheDocument();
    expect(
      screen.getByText(/aiCoustics: License key format is invalid/)
    ).toBeInTheDocument();
  });

  it("labels the person Caller on inbound calls (#1463)", async () => {
    render(<CallsScreen />, "/w/:workspaceRef/calls/*", "/w/ws-1/calls/room-1");
    expect(
      (await screen.findAllByRole("listitem", { name: "Caller turn" })).length
    ).toBeGreaterThan(0);
    // support-line is a Stream app, so its side reads "App".
    expect(
      screen.getAllByRole("listitem", { name: "App turn" }).length
    ).toBeGreaterThan(0);
  });

  it("labels the person Callee on outbound calls, Stream app side App (#1463)", async () => {
    render(<CallsScreen />, "/w/:workspaceRef/calls/*", "/w/ws-1/calls/room-2");
    expect(
      (await screen.findAllByRole("listitem", { name: "Callee turn" })).length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("listitem", { name: "App turn" }).length
    ).toBeGreaterThan(0);
  });

  it("titles an app turn Agent when the call's app isn't found (#1463)", async () => {
    render(<CallsScreen />, "/w/:workspaceRef/calls/*", "/w/ws-1/calls/room-3");
    expect(
      (await screen.findAllByRole("listitem", { name: "Agent turn" })).length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("listitem", { name: "Callee turn" }).length
    ).toBeGreaterThan(0);
  });

  it("lists calls", async () => {
    render(<CallsScreen />, "/w/:workspaceRef/calls/*", "/w/ws-1/calls");
    expect(await screen.findAllByText("Completed")).toHaveLength(3);
    expect(screen.getByText("3 calls")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeEnabled();
  });

  it("describes messages", () => {
    expect(describeMessage({ type: "session.end", reason: "app_hangup" })).toBe(
      "session.end: app_hangup"
    );
  });
});

describe("webhooks", () => {
  it("creates an endpoint, shows its secret and resends a delivery", async () => {
    const { user, api } = render(
      <WebhooksScreen />,
      "/w/:workspaceRef/webhooks",
      "/w/ws-1/webhooks"
    );
    const table = await screen.findByRole("table", { name: "Webhooks" });
    expect(
      await within(table).findByText("https://hooks.example.com/fonoster")
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Create webhook/ }));
    const drawer = await screen.findByRole("dialog", {
      name: "Create webhook"
    });
    await user.type(
      within(drawer).getByLabelText("URL"),
      "https://new.example.com"
    );
    await user.click(
      within(drawer).getByRole("button", { name: "Create webhook" })
    );
    const secret = await screen.findByRole("dialog", {
      name: "Save your signing secret"
    });
    expect((await api.listWebhooks()).map((w) => w.url)).toContain(
      "https://new.example.com"
    );
    await user.click(within(secret).getByLabelText("I've saved it"));
    await user.click(within(secret).getByRole("button", { name: "Done" }));

    await user.click(screen.getByRole("button", { name: "Resend evt_1" }));
    await waitFor(async () =>
      expect((await api.listDeliveries())[0].status).toBe("succeeded")
    );
  });

  it("edits an endpoint's events from its row menu, keeping its secret", async () => {
    const { user, api } = render(
      <WebhooksScreen />,
      "/w/:workspaceRef/webhooks",
      "/w/ws-1/webhooks"
    );
    const [before] = await api.listWebhooks();
    await user.click(
      await screen.findByRole("button", { name: `Actions for ${before.url}` })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const drawer = await screen.findByRole("dialog", {
      name: before.url.replace(/^https?:\/\//, "")
    });
    await user.click(
      within(drawer).getByRole("checkbox", { name: /Call failed/ })
    );
    await user.click(within(drawer).getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect((await api.listWebhooks())[0].events).toContain("call.failed")
    );
    expect((await api.listWebhooks())[0].secretHint).toBe(before.secretHint);
  });

  it("[DSH-067] opens a delivery and shows the event JSON it sent", async () => {
    const { user, api } = render(
      <WebhooksScreen />,
      "/w/:workspaceRef/webhooks",
      "/w/ws-1/webhooks"
    );
    const [delivery] = await api.listDeliveries();
    const opener = await screen.findByRole("button", {
      name: /^View call\.ended evt_1/
    });
    opener.focus();
    await user.keyboard("{Enter}");
    const drawer = await screen.findByRole("dialog", { name: "call.ended" });
    expect(drawer).toHaveTextContent("evt_1");
    expect(drawer).toHaveTextContent("Failed · 3 attempts · last 500");
    expect(drawer).toHaveTextContent("hooks.example.com/fonoster");
    expect(drawer).not.toHaveTextContent("https://");
    expect(drawer).toHaveTextContent(
      "The event as Fonoster stored it. Key order can differ from the bytes your server received, so don't use it to check a signature."
    );
    const body = within(drawer).getByRole("region", { name: "Body" });
    expect(body.textContent).toBe(JSON.stringify(delivery.event, null, 2));
    expect(
      within(drawer).queryByRole("button", { name: /Resend/ })
    ).not.toBeInTheDocument();

    const copied = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: copied },
      configurable: true
    });
    await user.click(within(drawer).getByRole("button", { name: "Copy body" }));
    expect(copied).toHaveBeenCalledWith(
      JSON.stringify(delivery.event, null, 2)
    );
    expect(
      await within(drawer).findByRole("button", { name: "Copied" })
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(opener).toHaveFocus();
  });

  it("opens a delivery from its row, but not from Resend", async () => {
    const { user } = render(
      <WebhooksScreen />,
      "/w/:workspaceRef/webhooks",
      "/w/ws-1/webhooks"
    );
    const table = await screen.findByRole("table", { name: "Deliveries" });
    await user.click(
      await within(table).findByRole("button", { name: "Resend evt_1" })
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(
      within(table).getByText("https://hooks.example.com/fonoster")
    );
    const drawer = await screen.findByRole("dialog", { name: "call.ended" });

    // A blocked clipboard says how to copy instead.
    const failed = vi.spyOn(toast, "error");
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("blocked")) },
      configurable: true
    });
    await user.click(within(drawer).getByRole("button", { name: "Copy body" }));
    expect(failed).toHaveBeenCalledWith(
      "Couldn't copy. Select the text and copy it instead."
    );
    failed.mockRestore();

    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(
      within(table).getByRole("button", { name: /^View call\.ended evt_1/ })
    ).toHaveFocus();
  });

  it("reads a delivered, a retrying and a deleted webhook's delivery", async () => {
    const api = createMockSessionApi();
    const event = (id: string) => ({ id, type: "call.ended", data: {} });
    const nextAttemptAt = "2026-10-15T12:40:00.000Z";
    const { user } = renderScreen(
      <SessionApiProvider
        value={{
          ...api,
          listDeliveries: async () => [
            {
              ref: "whd_ok",
              webhookRef: "whe_1",
              eventId: "evt_ok",
              eventType: "call.ended",
              status: "succeeded",
              attempts: 1,
              lastStatus: 200,
              event: event("evt_ok")
            },
            {
              ref: "whd_retry",
              webhookRef: "whe_gone",
              eventId: "evt_retry",
              eventType: "call.ended",
              status: "pending",
              attempts: 2,
              lastStatus: 0,
              nextAttemptAt,
              event: event("evt_retry")
            }
          ]
        }}
      >
        <WebhooksScreen />
      </SessionApiProvider>,
      { path: "/w/:workspaceRef/webhooks", route: "/w/ws-1/webhooks" }
    );

    await user.click(
      await screen.findByRole("button", { name: "View call.ended evt_ok" })
    );
    let drawer = await screen.findByRole("dialog", { name: "call.ended" });
    expect(drawer).toHaveTextContent("Delivered · 1 attempt · last 200");
    expect(drawer).toHaveTextContent("hooks.example.com/fonoster");
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );

    await user.click(
      screen.getByRole("button", { name: "View call.ended evt_retry" })
    );
    drawer = await screen.findByRole("dialog", { name: "call.ended" });
    expect(drawer).toHaveTextContent(
      `Retrying · 2 attempts · last no response · next try ${formatStarted(nextAttemptAt)}`
    );
    expect(drawer).toHaveTextContent("Deleted webhook");
  });

  it("validates endpoints", () => {
    expect(validateWebhook({ url: "http://x", events: [] })).toEqual({
      url: "Webhook URLs must use https://",
      events: "Choose at least one event"
    });
  });
});

describe("vendor keys", () => {
  it("shows which providers use the workspace's key and removes one", async () => {
    const { user, api } = render(
      <VendorKeysScreen />,
      "/w/:workspaceRef/vendor-keys",
      "/w/ws-1/vendor-keys"
    );
    const table = await screen.findByRole("table", { name: "Vendor keys" });
    expect(await within(table).findByText("Deepgram")).toBeInTheDocument();
    // Only the workspace's own keys are listed; ElevenLabs uses the platform's.
    expect(within(table).queryByText("ElevenLabs")).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Actions for Deepgram" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await user.type(screen.getByLabelText(/to confirm/), "DELETE");
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await api.listVendorKeys()).toEqual([]));
    expect(await screen.findByText("No vendor keys")).toBeInTheDocument();
  });

  it("adds a key for a provider that uses the platform's key", async () => {
    const { user, api } = render(
      <VendorKeysScreen />,
      "/w/:workspaceRef/vendor-keys",
      "/w/ws-1/vendor-keys"
    );
    await user.click(await screen.findByRole("button", { name: /Add key/ }));
    const drawer = await screen.findByRole("dialog", {
      name: "Add vendor key"
    });
    // Several providers can take a key (ElevenLabs, ai-coustics), so one is picked.
    await user.click(within(drawer).getByLabelText("Provider"));
    await user.click(await screen.findByRole("option", { name: "ElevenLabs" }));
    await user.click(within(drawer).getByRole("button", { name: "Add key" }));
    expect(within(drawer).getByText("Enter the API key")).toBeVisible();
    await user.type(within(drawer).getByLabelText("API key"), "sk-test");
    await user.click(within(drawer).getByRole("button", { name: "Add key" }));
    await waitFor(async () =>
      expect((await api.listVendorKeys()).map((k) => k.providerId)).toContain(
        "elevenlabs"
      )
    );
  });

  it("shows the platform keys note instead of Add key when no vendor is configured", async () => {
    const base = createMockSessionApi();
    const catalog = await base.getCatalog();
    const api = {
      ...base,
      getCatalog: async () => ({
        ...catalog,
        providers: catalog.providers.filter((p) => p.keyless)
      }),
      listVendorKeys: async () => []
    };
    renderScreen(
      <SessionApiProvider value={api}>
        <VendorKeysScreen />
      </SessionApiProvider>,
      { path: "/w/:workspaceRef/vendor-keys", route: "/w/ws-1/vendor-keys" }
    );
    expect(await screen.findByText("No vendors configured")).toBeVisible();
    expect(
      screen.getByRole("link", { name: /Add platform keys/ })
    ).toHaveAttribute("href", expect.stringContaining("#add-platform-keys"));
    expect(
      screen.queryByRole("button", { name: /Add key/ })
    ).not.toBeInTheDocument();
  });
});
