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
import { randomUUID } from "crypto";
import { Roomr } from "@fonoster/common";
import { FakeRoomr } from "@fonoster/conformance";
import { status } from "@grpc/grpc-js";
import { expect } from "chai";
import { connect, NatsConnection, StringCodec } from "nats";
import { codeOf, Who } from "./drivers";
import { getWorld, World } from "./world";

// control-plane "Calls can be ended through the API" (API-086 in
// mods/conformance/catalog/areas/api.md). A node in roomr-fake places an outbound call for an app
// of workspace A to a callee that keeps ringing; the apiserver learns the call from the node's
// events. EndCall from workspace B must not reach the node; EndCall from A ends the call.

const sc = StringCodec();

describe("@api control-plane: ending a call", function () {
  this.timeout(60_000);
  let world: World;
  let a: Who;
  let b: Who;
  let appRef: string;
  let nc: NatsConnection;
  let node: FakeRoomr;
  let roomr: ReturnType<typeof Roomr.createRoomrPool>;

  before(async function () {
    world = await getWorld();
    a = await world.as(world.ownerA, world.wsA);
    b = await world.as(world.ownerB, world.wsB);
    appRef = (
      await world.raw.call<{ ref: string }>(
        a,
        "Applications",
        "createApplication",
        {
          name: `Dialer ${world.unique()}`,
          type: "STREAM",
          url: "wss://apps.example.com/session"
        }
      )
    ).ref;
    nc = await connect({ servers: world.stack.natsUrl });
    node = new FakeRoomr({ nc, callee: "ring" });
    await node.start();
    roomr = Roomr.createRoomrPool();
    // A heartbeat gives the apiserver the node's address.
    await new Promise((r) => setTimeout(r, 2500));
  });

  after(async () => {
    roomr?.close();
    await node?.stop();
    await nc?.close();
  });

  const until = async (check: () => Promise<boolean> | boolean, ms = 8000) => {
    const deadline = Date.now() + ms;
    while (!(await check())) {
      if (Date.now() > deadline) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  /** A call of app A's workspace, ringing on the node. */
  async function ringing() {
    const callRef = randomUUID();
    await roomr.createCall(node.controlAddr, {
      callRef,
      to: { uri: "sip:+15551234567@routr" },
      metadata: { app_ref: appRef, from: "+15550001111", to: "+15551234567" }
    });
    await until(async () => (await node.callState(callRef)) === "ringing");
    // The apiserver reads the node's events on the bus.
    await new Promise((r) => setTimeout(r, 300));
    return callRef;
  }

  it("[API-086] ends a ringing call of the workspace, and only for that workspace", async function () {
    for (const driver of world.drivers) {
      const callRef = await ringing();
      const ended: Record<string, unknown>[] = [];
      const events = nc.subscribe(`roomr.events.${callRef}`, {
        callback: (_e, msg) => {
          const event = JSON.parse(sc.decode(msg.data));
          if (event.type === "call.ended") ended.push(event);
        }
      });

      // Another workspace's call: the same answer as an unknown call, and the call keeps ringing.
      const theirs = driver.call(b, "Calls", "endCall", { ref: callRef });
      expect(await codeOf(theirs), driver.name).to.equal(status.NOT_FOUND);
      await theirs.catch((e: Error) =>
        expect(e.message, driver.name).to.contain(`Call not found: ${callRef}`)
      );
      await new Promise((r) => setTimeout(r, 300));
      expect(await node.callState(callRef), driver.name).to.equal("ringing");
      expect(
        (await node.of("EndCall")).filter((r) => r.callRef === callRef),
        driver.name
      ).to.deep.equal([]);

      // The workspace's own call ends with cause removed.
      expect(
        await codeOf(driver.call(a, "Calls", "endCall", { ref: callRef })),
        driver.name
      ).to.equal("ok");
      await until(() => ended.length > 0);
      expect(ended[0], driver.name).to.include({ cause: "removed" });
      events.unsubscribe();
    }
  });
});
