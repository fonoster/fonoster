/*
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
import { expect } from "chai";
import { Session, SessionEndedError } from "../src";

const START = {
  type: "session.start",
  protocol: "fonoster.session.v1",
  sessionRef: "s1",
  callRef: "c1",
  appRef: "a1",
  direction: "outbound",
  from: "+1",
  to: "+2",
  metadata: {},
  handoff: null,
  audio: { codec: "pcm16", rate: 16000 },
  tracks: [{ id: 1, side: "inbound", kind: "audio", codec: "pcm16" }],
  speech: { voice: "fake/default", language: "en-US" }
};
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const hangup = { type: "session.end", reason: "caller_hangup" };

describe("@voice verbs on an ended session", function () {
  let unhandled: unknown[];
  let saved: NodeJS.UnhandledRejectionListener[];
  const onUnhandled = (e: unknown) => unhandled.push(e);
  beforeEach(() => {
    unhandled = [];
    saved = process.listeners("unhandledRejection");
    process.removeAllListeners("unhandledRejection");
    process.on("unhandledRejection", onUnhandled);
  });
  afterEach(() => {
    process.removeAllListeners("unhandledRejection");
    saved.forEach((l) => process.on("unhandledRejection", l));
  });

  const session = () =>
    new Session(
      START as never,
      {
        sendJson: () => undefined,
        sendBinary: () => undefined,
        close: () => undefined
      } as never
    );
  const end = (s: Session) =>
    s.receive(Buffer.from(JSON.stringify(hangup)), false);
  async function* one() {
    yield "hello";
  }
  async function* slow() {
    yield "hello";
    await tick(60);
    yield "world";
  }

  for (const [name, verb] of [
    ["say with text", (s: Session) => s.say("hello")],
    ["say with a stream", (s: Session) => s.say(one())],
    ["play", (s: Session) => s.play("https://example.com/a.wav")]
  ] as const) {
    it(`[VSD-007] ${name} after the end rejects once`, async function () {
      const s = session();
      end(s);
      const error = await verb(s).catch((e) => e);
      await tick();
      expect(error).to.be.instanceOf(SessionEndedError);
      expect(unhandled).to.deep.equal([]);
    });
  }

  it("[VSD-007] a stream say cut by the end rejects once", async function () {
    const s = session();
    const outcome = s.say(slow()).catch((e) => e);
    await tick();
    end(s);
    expect(await outcome).to.be.instanceOf(SessionEndedError);
    await tick();
    expect(unhandled).to.deep.equal([]);
  });
});
