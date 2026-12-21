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
import type { Application, CatalogItem } from "@fonoster/types";
import { describe, expect, it, vi } from "vitest";
import type { FonosterSdk } from "~/lib/client";
import {
  createSdkSessionApi,
  fromVcon,
  toCatalog,
  toRequest,
  toSessionApp
} from "./sdk-api";

describe("SDK adapter", () => {
  const app = {
    ref: "a1",
    name: "Bot",
    type: "STREAM",
    url: "wss://bot.example.com",
    protocol: "fonoster",
    signingSecretHint: "…abcd",
    speech: { voice: "elevenlabs/rachel", language: "es-419", patience: "low" },
    audio: { codec: "pcmu", rate: 8000 },
    fallbackAppRef: "",
    fallbackMessage: "Sorry",
    listeners: [{ url: "wss://l", tracks: "inbound" }],
    recording: "on",
    createdAt: new Date(),
    updatedAt: new Date()
  } as unknown as Application;

  it("maps an API app to the page's shape and back", () => {
    const mapped = toSessionApp(app);
    expect(mapped).toMatchObject({
      ref: "a1",
      type: "STREAM",
      audio: "pcmu-8000",
      fallback: { message: "Sorry" },
      recording: "on",
      speech: {
        voice: "elevenlabs/rachel",
        language: "es-419",
        patience: "low"
      }
    });
    const request = toRequest(mapped);
    expect(request).toMatchObject({
      name: "Bot",
      url: "wss://bot.example.com",
      protocol: "fonoster",
      audio: { codec: "pcmu", rate: 8000 },
      fallbackMessage: "Sorry",
      recording: "on",
      listeners: [{ url: "wss://l", tracks: "inbound" }]
    });
    expect(request.fallbackAppRef).toBeUndefined();
  });

  it("maps the AMD setting both ways, keeping the window (AO-B1)", () => {
    const on = toSessionApp({
      ...app,
      amd: { enabled: true, windowMs: 3000 }
    } as Application);
    expect(on).toMatchObject({ amd: true, amdWindowMs: 3000 });
    expect(toRequest(on).amd).toEqual({ enabled: true, windowMs: 3000 });
    const off = toSessionApp({
      ...app,
      amd: { enabled: false, windowMs: 0 }
    } as Application);
    expect(off.amd).toBe(false);
    expect(toRequest(off).amd).toBeUndefined();
    expect(toRequest({ ...off, amd: true }).amd).toEqual({ enabled: true });
    // Hang-up on machines is kept through a save.
    const hangs = toSessionApp({
      ...app,
      amd: { enabled: true, windowMs: 0, hangupOnMachine: true }
    } as Application);
    expect(hangs).toMatchObject({ amd: true, amdHangupOnMachine: true });
    expect(toRequest(hangs).amd).toEqual({
      enabled: true,
      hangupOnMachine: true
    });
  });

  it("sends the agent and no URL for an Autopilot app on the hosted Autopilot", () => {
    const request = toRequest({
      ...toSessionApp(app),
      type: "AUTOPILOT",
      url: "",
      protocol: "twilio",
      agent: { languageModel: { model: "openai/gpt-4o-mini" } }
    });
    expect(request.url).toBeUndefined();
    expect(request.protocol).toBe("fonoster");
    expect(request.intelligence?.config).toEqual({
      languageModel: { model: "openai/gpt-4o-mini" }
    });
  });

  it("builds the pickers from the catalog", () => {
    const items = [
      {
        id: "deepgram",
        kind: "provider",
        label: "Deepgram",
        state: "active",
        providerId: "deepgram"
      },
      {
        id: "aicoustics",
        kind: "provider",
        label: "ai-coustics",
        state: "active",
        providerId: "aicoustics",
        capabilities: ["nc"]
      },
      {
        id: "deepgram/nova-3",
        kind: "model",
        type: "stt",
        state: "active",
        providerId: "deepgram",
        languages: ["es-419", "en-US"]
      },
      {
        id: "deepgram/aura-2-thalia-en",
        kind: "voice",
        state: "deprecated",
        replacement: "deepgram/aura-3",
        providerId: "deepgram",
        languages: ["en-US"]
      }
    ] as CatalogItem[];
    const catalog = toCatalog(items);
    // Names come from the catalog, not from a list in the dashboard.
    expect(catalog.providers.map((p) => p.label)).toEqual([
      "Deepgram",
      "ai-coustics"
    ]);
    expect(catalog.sttModels.map((p) => p.id)).toEqual(["deepgram/nova-3"]);
    expect(catalog.voices[0]).toMatchObject({
      state: "deprecated",
      replacement: "deepgram/aura-3"
    });
    expect(catalog.languages.map((l) => l.id)).toEqual(["en-US", "es-419"]);
    expect(catalog.voices[0].languages).toEqual(["en-US"]);
    expect(catalog.llmModels).toEqual([]);
  });

  it("reads turns, decisions and warnings from a vCon", () => {
    const summary = {
      callRef: "c1",
      appRef: "a1",
      from: "+1",
      to: "+2",
      direction: "inbound",
      startedAt: "2026-10-15T10:00:00.000Z",
      durationMs: 5000,
      status: "completed",
      version: 1
    };
    const record = fromVcon(summary, {
      redacted: true,
      vcon: {
        dialog: [
          {
            type: "recording",
            url: "parts/recording.wav",
            content_hash: "sha512-x"
          },
          {
            type: "text",
            originator: 2,
            start: "2026-10-15T10:00:01.000Z",
            body: "Hi there"
          },
          {
            type: "text",
            originator: 0,
            start: "2026-10-15T10:00:03.000Z",
            body: "Hello"
          }
        ],
        analysis: [
          {
            type: "turn_decisions",
            body: [
              {
                at: "2026-10-15T10:00:03.000Z",
                type: "turn.ended",
                text: "Hello"
              }
            ]
          }
        ],
        fonoster: {
          startedAt: "2026-10-15T10:00:00.000Z",
          endReason: "caller_hangup",
          missing: ["recording"],
          failures: []
        }
      }
    });
    expect(record.turns).toEqual([
      expect.objectContaining({
        side: "agent",
        text: "Hi there",
        startMs: 1000
      }),
      expect.objectContaining({
        side: "caller",
        text: "Hello",
        startMs: 3000,
        outcome: "ok"
      })
    ]);
    expect(record.messages[0]).toMatchObject({
      at: 3000,
      message: { type: "turn.ended", text: "Hello" }
    });
    expect(record.warnings).toEqual(["Missing: recording"]);
    expect(record.endReason).toBe("caller_hangup");
    expect(record.recording).toEqual({ sha256: "sha512-x" });
    expect(record.knowledgeSearches).toEqual([]);
  });

  it("reads a turn's side from its originator party role (#1463)", () => {
    const summary = {
      callRef: "c1",
      appRef: "a1",
      from: "+1",
      to: "+2",
      direction: "outbound",
      startedAt: "2026-10-15T10:00:00.000Z",
      durationMs: 5000,
      status: "completed",
      version: 1
    };
    const parties = [{ role: "caller" }, { role: "callee" }, { role: "agent" }];
    const text = (originator: number) => ({
      type: "text",
      originator,
      start: "2026-10-15T10:00:01.000Z",
      body: "hi"
    });

    // Person at originator 0, app (role "agent") at originator 2.
    expect(
      fromVcon(summary, {
        vcon: { parties, dialog: [text(0), text(2)] }
      }).turns.map((t) => t.side)
    ).toEqual(["caller", "agent"]);

    // Person at originator 1 (role "callee"): the party role wins over the
    // index rule, which would call originator 1 the agent. (Outbound records
    // move the person to index 1 once #1464 ships.)
    expect(
      fromVcon(summary, {
        vcon: { parties, dialog: [text(1), text(2)] }
      }).turns.map((t) => t.side)
    ).toEqual(["caller", "agent"]);
  });

  it("falls back to the originator index when the vCon has no parties (#1463)", () => {
    const summary = {
      callRef: "c1",
      appRef: "a1",
      from: "+1",
      to: "+2",
      direction: "outbound",
      startedAt: "2026-10-15T10:00:00.000Z",
      durationMs: 5000,
      status: "completed",
      version: 1
    };
    const text = (originator: number) => ({
      type: "text",
      originator,
      start: "2026-10-15T10:00:01.000Z",
      body: "hi"
    });
    expect(
      fromVcon(summary, {
        vcon: { dialog: [text(0), text(1)] }
      }).turns.map((t) => t.side)
    ).toEqual(["caller", "agent"]);
  });

  it("reads tool call details and knowledge searches from the autopilot.turn notes", () => {
    const record = fromVcon(
      {
        callRef: "c1",
        appRef: "a1",
        from: "+1",
        to: "+2",
        direction: "inbound",
        startedAt: "2026-10-15T10:00:00.000Z",
        durationMs: 5000,
        status: "completed",
        version: 1
      },
      {
        vcon: {
          dialog: [],
          analysis: [
            {
              type: "app_notes",
              body: [
                {
                  at: "2026-10-15T10:00:02.000Z",
                  kind: "autopilot.turn",
                  toolCalls: [
                    { name: "old_record", ok: true },
                    {
                      name: "get_hours",
                      ok: false,
                      // Started before the note was written (after the reply).
                      startedAtMs: Date.parse("2026-10-15T10:00:01.500Z"),
                      method: "GET",
                      status: 503,
                      durationMs: 210,
                      parameters: '{"day":"monday"}',
                      error: "HTTP 503: busy"
                    }
                  ],
                  knowledgeSearches: [
                    {
                      query: "When are you open?",
                      startedAtMs: Date.parse("2026-10-15T10:00:01.200Z"),
                      passages: [
                        {
                          text: "Open 9 to 5.",
                          source: "hours.pdf",
                          score: 0.9
                        }
                      ],
                      durationMs: 40
                    },
                    {
                      query: "Parking?",
                      passages: [],
                      durationMs: 800,
                      timedOut: true
                    },
                    {
                      query: "Refunds?",
                      passages: [],
                      durationMs: 12,
                      failed: true,
                      error: "vector store down"
                    }
                  ]
                }
              ]
            }
          ],
          fonoster: { startedAt: "2026-10-15T10:00:00.000Z" }
        }
      }
    );
    expect(record.toolCalls).toEqual([
      { at: 2000, name: "old_record", ok: true },
      {
        at: 1500,
        name: "get_hours",
        ok: false,
        method: "GET",
        status: 503,
        durationMs: 210,
        parameters: '{"day":"monday"}',
        error: "HTTP 503: busy"
      }
    ]);
    expect(record.knowledgeSearches).toEqual([
      {
        at: 1200,
        query: "When are you open?",
        passages: [{ text: "Open 9 to 5.", source: "hours.pdf", score: 0.9 }],
        durationMs: 40
      },
      {
        at: 2000,
        query: "Parking?",
        passages: [],
        durationMs: 800,
        timedOut: true
      },
      {
        at: 2000,
        query: "Refunds?",
        passages: [],
        durationMs: 12,
        failed: true,
        error: "vector store down"
      }
    ]);
  });

  it("splits an answer's wait by stage from Autopilot's turn note, when it has them", () => {
    const summary = {
      callRef: "c1",
      appRef: "a1",
      from: "+1",
      to: "+2",
      direction: "inbound",
      startedAt: "2026-10-15T10:00:00.000Z",
      durationMs: 9000,
      status: "completed",
      version: 1
    };
    const text = (originator: number, second: number, body: string) => ({
      type: "text",
      originator,
      start: `2026-10-15T10:00:0${second}.000Z`,
      duration: 1,
      body
    });
    const ended = (second: number) => ({
      at: `2026-10-15T10:00:0${second + 1}.000Z`,
      type: "turn.ended"
    });
    const record = fromVcon(summary, {
      vcon: {
        // Two answers: the first has a note with stages, the second one from an older Autopilot.
        dialog: [
          text(0, 1, "Hours?"),
          text(2, 3, "Nine to five."),
          text(0, 5, "Thanks"),
          text(2, 7, "Bye.")
        ],
        analysis: [
          { type: "turn_decisions", body: [ended(1), ended(5)] },
          {
            type: "app_notes",
            body: [
              {
                at: "2026-10-15T10:00:04.000Z",
                kind: "autopilot.turn",
                llmMs: 600,
                ttsMs: 300
              },
              { at: "2026-10-15T10:00:08.000Z", kind: "autopilot.turn" }
            ]
          }
        ],
        fonoster: { startedAt: "2026-10-15T10:00:00.000Z" }
      }
    });
    const answers = record.turns.filter((t) => t.side === "agent");
    expect(answers[0]).toMatchObject({
      firstAudioMs: 1000,
      stages: { llmMs: 600, ttsMs: 300 }
    });
    expect(answers[1].firstAudioMs).toBe(1000);
    expect(answers[1].stages).toBeUndefined();
  });

  it("matches turn notes to answers one to one, in time order", () => {
    const summary = {
      callRef: "c1",
      appRef: "a1",
      from: "+1",
      to: "+2",
      direction: "inbound",
      startedAt: "2026-10-15T10:00:00.000Z",
      durationMs: 9000,
      status: "completed",
      version: 1
    };
    const text = (originator: number, second: number, body: string) => ({
      type: "text",
      originator,
      start: `2026-10-15T10:00:0${second}.000Z`,
      duration: 1,
      body
    });
    const note = (at: string, stages?: { llmMs: number; ttsMs: number }) => ({
      at: `2026-10-15T10:00:0${at}Z`,
      kind: "autopilot.turn",
      ...stages
    });
    const record = fromVcon(summary, {
      vcon: {
        dialog: [
          text(0, 1, "Hours?"),
          text(2, 3, "Nine to five."),
          text(0, 5, "Thanks"),
          text(2, 7, "Bye.")
        ],
        analysis: [
          {
            type: "app_notes",
            // The first answer's own note has no stages; the next note in its window is not its.
            body: [
              note("4.000"),
              note("4.500", { llmMs: 1, ttsMs: 1 }),
              note("8.000", { llmMs: 700, ttsMs: 200 })
            ]
          }
        ],
        fonoster: { startedAt: "2026-10-15T10:00:00.000Z" }
      }
    });
    const answers = record.turns.filter((t) => t.side === "agent");
    expect(answers[0].stages).toBeUndefined();
    expect(answers[1].stages).toEqual({ llmMs: 700, ttsMs: 200 });
  });
});

describe("SDK adapter saves", () => {
  const agent = {
    ref: "ap-1",
    name: "Billing",
    type: "AUTOPILOT",
    url: "wss://autopilot.example.com",
    protocol: "fonoster",
    signingSecretHint: "",
    speech: {
      voice: "deepgram/aura-2-celeste-es",
      language: "es-419",
      sttModel: "deepgram/nova-3",
      ttsModel: "deepgram/aura-2",
      silenceTimeoutMs: 9000,
      patience: ""
    },
    fallbackAppRef: "",
    fallbackMessage: "",
    listeners: [],
    recording: "",
    amd: { enabled: false, windowMs: 0 },
    intelligence: {
      productRef: "llm.openai",
      config: { languageModel: { model: "openai/gpt-4o-mini" } }
    },
    createdAt: new Date(),
    updatedAt: new Date()
  } as unknown as Application;

  const fakeSdk = (saved: Application) => {
    const updateApplication = vi.fn().mockResolvedValue({ ref: saved.ref });
    const sdk = {
      applications: {
        getApplication: vi.fn().mockResolvedValue(saved),
        updateApplication
      }
    } as unknown as FonosterSdk;
    return { api: createSdkSessionApi(sdk), updateApplication };
  };

  it("call handling keeps the agent's agent and speech", async () => {
    // The drawer's draft is older: the agent page changed the agent and voice since.
    const drawerDraft = toSessionApp({
      ...agent,
      speech: { voice: "deepgram/old", language: "en-US" },
      intelligence: { productRef: "llm.openai", config: { old: true } }
    } as unknown as Application);
    const { api, updateApplication } = fakeSdk({
      ...agent,
      speech: { ...agent.speech, voice: "deepgram/old", language: "en-US" }
    } as Application);
    const { signingSecretHint: _h, ...edit } = {
      ...drawerDraft,
      fallback: { appRef: "app-2", message: "Hold on" },
      listeners: [{ url: "wss://l", tracks: "both" as const }],
      recording: "on" as const,
      amd: true,
      amdWindowMs: 2500
    };
    await api.saveApp(edit);
    const request = updateApplication.mock.calls[0][0];
    expect(request).toMatchObject({
      ref: "ap-1",
      name: "Billing",
      type: "AUTOPILOT",
      intelligence: { config: agent.intelligence!.config },
      speech: {
        voice: "deepgram/old",
        language: "en-US",
        ttsModel: "deepgram/aura-2",
        silenceTimeoutMs: 9000
      },
      fallbackAppRef: "app-2",
      fallbackMessage: "Hold on",
      listeners: [{ url: "wss://l", tracks: "both" }],
      recording: "on",
      amd: { enabled: true, windowMs: 2500 }
    });
    // The app had no audio format; the drawer's default doesn't add one.
    expect(request.audio).toBeUndefined();
  });

  it("an app edit keeps the settings the drawer doesn't show", async () => {
    const stream = {
      ...agent,
      ref: "st-1",
      type: "STREAM",
      url: "wss://bot.example.com",
      audio: { codec: "pcmu", rate: 8000 },
      listeners: [{ url: "wss://l", tracks: "inbound" }],
      recording: "on",
      amd: { enabled: true, windowMs: 3000 },
      intelligence: undefined
    } as unknown as Application;
    const { api, updateApplication } = fakeSdk(stream);
    const { signingSecretHint: _h, ...draft } = toSessionApp(stream);
    await api.saveApp({ ...draft, name: "Renamed" });
    expect(updateApplication.mock.calls[0][0]).toMatchObject({
      ref: "st-1",
      name: "Renamed",
      url: "wss://bot.example.com",
      audio: { codec: "pcmu", rate: 8000 },
      listeners: [{ url: "wss://l", tracks: "inbound" }],
      recording: "on",
      amd: { enabled: true, windowMs: 3000 },
      speech: { ttsModel: "deepgram/aura-2", silenceTimeoutMs: 9000 }
    });
  });

  const streamApp = {
    ...agent,
    ref: "st-2",
    type: "STREAM",
    url: "wss://bot.example.com",
    intelligence: undefined,
    speech: {
      voice: "deepgram/flux-fernanda-es",
      ttsModel: "deepgram/aura-2",
      speed: 1.1,
      language: "es-MX"
    }
  } as unknown as Application;

  it("an app's TTS model and speed are read and sent", async () => {
    const draft = toSessionApp(streamApp);
    expect(draft.speech).toMatchObject({
      ttsModel: "deepgram/aura-2",
      speed: 1.1
    });
    const { api, updateApplication } = fakeSdk(streamApp);
    const { signingSecretHint: _h, ...edit } = draft;
    await api.saveApp({
      ...edit,
      speech: { ...edit.speech, ttsModel: "deepgram/flux", speed: 0.9 }
    });
    expect(updateApplication.mock.calls[0][0].speech).toMatchObject({
      ttsModel: "deepgram/flux",
      speed: 0.9
    });
  });

  it("an app's cleared voice, TTS model and speed clear the saved ones", async () => {
    const { api, updateApplication } = fakeSdk(streamApp);
    const { signingSecretHint: _h, ...edit } = toSessionApp(streamApp);
    await api.saveApp({
      ...edit,
      speech: {
        ...edit.speech,
        voice: "",
        ttsModel: undefined,
        speed: undefined
      }
    });
    const { speech } = updateApplication.mock.calls[0][0];
    expect(speech.voice).toBeUndefined();
    expect(speech.ttsModel).toBeUndefined();
    expect(speech.speed).toBeUndefined();
    expect(speech.language).toBe("es-MX");
  });
});
