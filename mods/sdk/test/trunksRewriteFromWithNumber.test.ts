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
import { expect } from "chai";
import { FonosterClient } from "../src/client/types";
import * as Node from "../src/generated/node/trunks_pb";
import { Trunks } from "../src/Trunks";

type Sent = {
  create?: Node.CreateTrunkRequest;
  update?: Node.UpdateTrunkRequest;
};

function trunkPB(rewriteFromWithNumber?: boolean) {
  const t = new Node.Trunk();
  t.setRef("trunk-1");
  t.setName("Acme");
  if (rewriteFromWithNumber !== undefined)
    t.setRewriteFromWithNumber(rewriteFromWithNumber);
  return Node.Trunk.deserializeBinary(t.serializeBinary());
}

// A Trunks client that keeps each request as the server would read it off the wire
function fakeClient(sent: Sent, stored = trunkPB()) {
  const ok = { toObject: () => ({ ref: "trunk-1" }) };
  return {
    getMetadata: () => ({}),
    getTrunksClient: () => ({
      createTrunk: (
        req: Node.CreateTrunkRequest,
        _m: unknown,
        cb: (e: null, r: unknown) => void
      ) => {
        sent.create = Node.CreateTrunkRequest.deserializeBinary(
          req.serializeBinary()
        );
        cb(null, ok);
      },
      updateTrunk: (
        req: Node.UpdateTrunkRequest,
        _m: unknown,
        cb: (e: null, r: unknown) => void
      ) => {
        sent.update = Node.UpdateTrunkRequest.deserializeBinary(
          req.serializeBinary()
        );
        cb(null, ok);
      },
      getTrunk: (_r: unknown, _m: unknown, cb: (e: null, r: unknown) => void) =>
        cb(null, stored),
      listTrunks: (
        _r: unknown,
        _m: unknown,
        cb: (e: null, r: Node.ListTrunksResponse) => void
      ) => {
        const response = new Node.ListTrunksResponse();
        response.setItemsList([stored]);
        cb(null, response);
      }
    })
  } as unknown as FonosterClient;
}

const TRUNK = { name: "Acme", inboundUri: "acme.pstn.fonoster.com" };

describe("@sdk[trunks/rewriteFromWithNumber]", function () {
  it("sends false with presence on createTrunk and updateTrunk", async function () {
    // Arrange
    const sent: Sent = {};
    const trunks = new Trunks(fakeClient(sent));

    // Act
    await trunks.createTrunk({
      ...TRUNK,
      sendRegister: false,
      rewriteFromWithNumber: false
    });
    await trunks.updateTrunk({ ref: "trunk-1", rewriteFromWithNumber: false });

    // Assert
    expect(sent.create!.hasRewriteFromWithNumber()).to.equal(true);
    expect(sent.create!.getRewriteFromWithNumber()).to.equal(false);
    expect(sent.update!.hasRewriteFromWithNumber()).to.equal(true);
    expect(sent.update!.getRewriteFromWithNumber()).to.equal(false);
  });

  it("sends true when the request sets it", async function () {
    // Arrange
    const sent: Sent = {};
    const trunks = new Trunks(fakeClient(sent));

    // Act
    await trunks.updateTrunk({ ref: "trunk-1", rewriteFromWithNumber: true });

    // Assert
    expect(sent.update!.getRewriteFromWithNumber()).to.equal(true);
  });

  it("leaves the field absent when the request leaves it out", async function () {
    // Arrange
    const sent: Sent = {};
    const trunks = new Trunks(fakeClient(sent));

    // Act
    await trunks.createTrunk({ ...TRUNK, sendRegister: false });
    await trunks.updateTrunk({ ref: "trunk-1", name: "Acme backup" });

    // Assert
    expect(sent.create!.hasRewriteFromWithNumber()).to.equal(false);
    expect(sent.update!.hasRewriteFromWithNumber()).to.equal(false);
  });

  it("returns a boolean from getTrunk and listTrunks, false on a Trunk without the field", async function () {
    for (const [stored, value] of [
      [trunkPB(true), true],
      [trunkPB(), false]
    ] as const) {
      // Arrange
      const trunks = new Trunks(fakeClient({}, stored));

      // Act
      const trunk = await trunks.getTrunk("trunk-1");
      const list = await trunks.listTrunks({ pageSize: 10 });

      // Assert
      expect(trunk.rewriteFromWithNumber).to.equal(value);
      expect(list.items[0].rewriteFromWithNumber).to.equal(value);
    }
  });
});
