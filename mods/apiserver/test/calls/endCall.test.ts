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
import { workspaceResourceAccess } from "@fonoster/common";
import { Metadata, status } from "@grpc/grpc-js";
import * as chai from "chai";
import { expect } from "chai";
import { createSandbox, SinonStub } from "sinon";
import sinonChai from "sinon-chai";
import { TEST_UUID } from "../utils";

chai.use(sinonChai);
const sandbox = createSandbox();

const WORKSPACE = "WOacme000000000000000000000000000";
const OTHER = "WOother00000000000000000000000000";
const NODE = "node-1";
const ADDR = "10.0.0.5:50061";
const APP = "6f1c2c3e-0000-4000-8000-000000000001";

type Deps = {
  registryCall: SinonStub;
  nodeCall: SinonStub;
  isWorkspaceApp: SinonStub;
  addressOf: SinonStub;
  roomr: { endCall: SinonStub };
  fetchSingleCall: SinonStub;
};

function deps(overrides: Partial<Deps> = {}): Deps {
  return {
    registryCall: sandbox.stub().resolves(undefined),
    nodeCall: sandbox.stub().returns(undefined),
    isWorkspaceApp: sandbox.stub().resolves(false),
    addressOf: sandbox
      .stub()
      .callsFake((nodeRef: string) => (nodeRef === NODE ? ADDR : undefined)),
    roomr: { endCall: sandbox.stub().resolves() },
    fetchSingleCall: sandbox.stub().resolves(null),
    ...overrides
  };
}

async function run(d: Deps, ref = TEST_UUID, accessKeyId = WORKSPACE) {
  const { endCall } = await import("../../src/calls/endCall");
  const metadata = new Metadata();
  metadata.set("accessKeyId", accessKeyId);
  const callback = sandbox.stub();
  await endCall(d)({ metadata, request: { ref } } as never, callback);
  return callback;
}

describe("@calls/endCall", function () {
  afterEach(function () {
    return sandbox.restore();
  });

  it("is open to every workspace role", function () {
    expect(workspaceResourceAccess).to.include(
      "/fonoster.calls.v1beta2.Calls/EndCall"
    );
  });

  it("ends a call the registry gives to the workspace", async function () {
    const d = deps({
      registryCall: sandbox
        .stub()
        .resolves({ callRef: TEST_UUID, nodeId: NODE, workspaceRef: WORKSPACE })
    });

    const callback = await run(d);

    expect(d.roomr.endCall).to.have.been.calledOnceWithExactly(ADDR, {
      callRef: TEST_UUID
    });
    expect(callback).to.have.been.calledOnceWith(null, {});
  });

  it("ends a ringing call placed for an app of the workspace", async function () {
    const d = deps({
      nodeCall: sandbox.stub().returns({ appRef: APP, nodeRef: NODE }),
      isWorkspaceApp: sandbox
        .stub()
        .callsFake(
          async (ak: string, app: string) => ak === WORKSPACE && app === APP
        )
    });

    const callback = await run(d);

    expect(d.isWorkspaceApp).to.have.been.calledWith(WORKSPACE, APP);
    expect(d.roomr.endCall).to.have.been.calledOnceWithExactly(ADDR, {
      callRef: TEST_UUID
    });
    expect(callback).to.have.been.calledOnceWith(null, {});
  });

  it("answers NOT_FOUND for another workspace's call and sends nothing", async function () {
    const registry = await run(
      deps({
        registryCall: sandbox
          .stub()
          .resolves({ callRef: TEST_UUID, nodeId: NODE, workspaceRef: OTHER })
      })
    );
    const d = deps({
      nodeCall: sandbox.stub().returns({ appRef: APP, nodeRef: NODE }),
      isWorkspaceApp: sandbox.stub().resolves(false)
    });
    const events = await run(d);

    for (const callback of [registry, events])
      expect(callback.firstCall.args[0]).to.deep.equal({
        code: status.NOT_FOUND,
        message: `Call not found: ${TEST_UUID}`
      });
    expect(d.roomr.endCall).to.not.have.been.called;
  });

  it("answers NOT_FOUND for an unknown call", async function () {
    const d = deps();

    const callback = await run(d);

    expect(callback.firstCall.args[0]).to.deep.equal({
      code: status.NOT_FOUND,
      message: `Call not found: ${TEST_UUID}`
    });
    expect(d.fetchSingleCall).to.have.been.calledWith(WORKSPACE, TEST_UUID);
    expect(d.roomr.endCall).to.not.have.been.called;
  });

  it("answers OK and sends nothing for a call that already has a record", async function () {
    const d = deps({
      fetchSingleCall: sandbox.stub().resolves({ ref: TEST_UUID })
    });

    const callback = await run(d);

    expect(callback).to.have.been.calledOnceWith(null, {});
    expect(d.roomr.endCall).to.not.have.been.called;
  });

  it("answers OK when the node no longer has the call", async function () {
    const { Roomr } = await import("@fonoster/common");
    const d = deps({
      registryCall: sandbox
        .stub()
        .resolves({
          callRef: TEST_UUID,
          nodeId: NODE,
          workspaceRef: WORKSPACE
        }),
      roomr: {
        endCall: sandbox
          .stub()
          .rejects(new Roomr.RoomrError(status.NOT_FOUND, "no such call"))
      }
    });

    const callback = await run(d);

    expect(callback).to.have.been.calledOnceWith(null, {});
  });

  it("answers UNAVAILABLE when the node fails the request", async function () {
    const { Roomr } = await import("@fonoster/common");
    const failing = deps({
      registryCall: sandbox
        .stub()
        .resolves({
          callRef: TEST_UUID,
          nodeId: NODE,
          workspaceRef: WORKSPACE
        }),
      roomr: {
        endCall: sandbox
          .stub()
          .rejects(new Roomr.RoomrError(status.DEADLINE_EXCEEDED, "timed out"))
      }
    });
    const unknownNode = deps({
      registryCall: sandbox.stub().resolves({
        callRef: TEST_UUID,
        nodeId: "node-gone",
        workspaceRef: WORKSPACE
      })
    });

    const failed = await run(failing);
    const noAddress = await run(unknownNode);

    expect(failed.firstCall.args[0]).to.deep.equal({
      code: status.UNAVAILABLE,
      message: "The call could not be ended: timed out"
    });
    expect(noAddress.firstCall.args[0].code).to.equal(status.UNAVAILABLE);
    expect(unknownNode.roomr.endCall).to.not.have.been.called;
  });

  it("answers INVALID_ARGUMENT for a ref that is not a UUID", async function () {
    const d = deps();

    const callback = await run(d, "not-a-uuid");

    expect(callback.firstCall.args[0].code).to.equal(status.INVALID_ARGUMENT);
    expect(d.roomr.endCall).to.not.have.been.called;
  });
});
