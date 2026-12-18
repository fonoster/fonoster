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
import { EventEmitter } from "events";
import * as chai from "chai";
import { expect } from "chai";
import chaiAsPromised from "chai-as-promised";
import { Empty } from "google-protobuf/google/protobuf/empty_pb";
import sinonChai from "sinon-chai";
import * as pb from "../src/generated/node/calls_pb";

chai.use(chaiAsPromised);
chai.use(sinonChai);

describe("@sdk[Calls]", function () {
  it("should not crash when trackCall emits 'error' before the caller iterates statusStream", async function () {
    // Arrange
    const { Calls } = await import("../src/Calls");

    const stream = new EventEmitter();

    class CreateCallResponse {
      getRef(): string {
        return "00000000-0000-0000-0000-000000000000";
      }
    }
    const createCallResponse = new CreateCallResponse();

    const client = {
      createCall: (
        _req: unknown,
        _metadata: unknown,
        callback: (err: Error | null, res: unknown) => void
      ) => callback(null, createCallResponse),
      trackCall: () => stream
    };

    const fonosterClient = {
      getCallsClient: () => client,
      getMetadata: () => ({})
    };

    // Act
    const calls = new Calls(fonosterClient as never);
    const { statusStream } = await calls.createCall({
      from: "+18287854037",
      to: "+17853178070",
      appRef: "00000000-0000-0000-0000-000000000000"
    });

    // Simulate the stream failing before the caller ever starts iterating
    // (e.g. a "14 UNAVAILABLE: stream timeout" arriving while the caller is
    // still doing other work). Previously this crashed the process because
    // no "error" listener was attached yet.
    stream.emit("error", new Error("14 UNAVAILABLE: stream timeout"));

    // Assert: the error surfaces as a rejection from the async generator,
    // not as an unhandled EventEmitter exception.
    const iterate = async () => {
      // eslint-disable-next-line no-loops/no-loops
      for await (const _status of statusStream) {
        // no-op
      }
    };

    await expect(iterate()).to.be.rejectedWith(
      "14 UNAVAILABLE: stream timeout"
    );
  });

  it("should yield statuses received before consumption starts", async function () {
    // Arrange
    const { Calls } = await import("../src/Calls");

    const stream = new EventEmitter();

    class CreateCallResponse {
      getRef(): string {
        return "00000000-0000-0000-0000-000000000000";
      }
    }
    const createCallResponse = new CreateCallResponse();

    const client = {
      createCall: (
        _req: unknown,
        _metadata: unknown,
        callback: (err: Error | null, res: unknown) => void
      ) => callback(null, createCallResponse),
      trackCall: () => stream
    };

    const fonosterClient = {
      getCallsClient: () => client,
      getMetadata: () => ({})
    };

    // Act
    const calls = new Calls(fonosterClient as never);
    const { statusStream } = await calls.createCall({
      from: "+18287854037",
      to: "+17853178070",
      appRef: "00000000-0000-0000-0000-000000000000"
    });

    stream.emit("data", { toObject: () => ({ status: 2 }) });
    stream.emit("end");

    const statuses = [];
    // eslint-disable-next-line no-loops/no-loops
    for await (const status of statusStream) {
      statuses.push(status);
    }

    // Assert
    expect(statuses).to.deep.equal([{ status: "ANSWER" }]);
  });

  it("should yield the hangup cause with the status that ends an unanswered call", async function () {
    // Arrange
    const { Calls } = await import("../src/Calls");
    const stream = new EventEmitter();
    const client = {
      createCall: (
        _req: unknown,
        _metadata: unknown,
        callback: (err: Error | null, res: unknown) => void
      ) =>
        callback(null, {
          getRef: () => "00000000-0000-0000-0000-000000000000"
        }),
      trackCall: () => stream
    };
    const fonosterClient = {
      getCallsClient: () => client,
      getMetadata: () => ({})
    };

    // Act
    const calls = new Calls(fonosterClient as never);
    const { statusStream } = await calls.createCall({
      from: "+18287854037",
      to: "+17853178070",
      appRef: "00000000-0000-0000-0000-000000000000"
    });

    // CallStatus.UNKNOWN (0) is no cause; 7 is USER_BUSY
    stream.emit("data", { toObject: () => ({ status: 4, hangupCause: 0 }) });
    stream.emit("data", { toObject: () => ({ status: 3, hangupCause: 7 }) });
    stream.emit("end");

    const statuses = [];
    // eslint-disable-next-line no-loops/no-loops
    for await (const status of statusStream) {
      statuses.push(status);
    }

    // Assert
    expect(statuses).to.deep.equal([
      { status: "PROGRESS" },
      { status: "BUSY", hangupCause: "USER_BUSY" }
    ]);
  });

  it("should map the numeric amdStatus enum to its string name on getCall", async function () {
    // Arrange
    const { Calls } = await import("../src/Calls");

    class CallDetailRecordResponse {
      getRef(): string {
        return "00000000-0000-0000-0000-000000000000";
      }
      getAmdStatus(): number {
        return 2; // CallDetailRecord.AmdStatus.MACHINE
      }
      getAmdConfidence(): number {
        return 1;
      }
      getAmdDetector(): string {
        return "asterisk-amd@1";
      }
    }
    const response = new CallDetailRecordResponse();

    const client = {
      getCall: (
        _req: unknown,
        _metadata: unknown,
        callback: (err: Error | null, res: unknown) => void
      ) => callback(null, response)
    };

    const fonosterClient = {
      getCallsClient: () => client,
      getMetadata: () => ({})
    };

    // Act
    const calls = new Calls(fonosterClient as never);
    const result = await calls.getCall("00000000-0000-0000-0000-000000000000");

    // Assert
    expect(result).to.deep.equal({
      ref: "00000000-0000-0000-0000-000000000000",
      amdStatus: "MACHINE",
      amdConfidence: 1,
      amdDetector: "asterisk-amd@1"
    });
  });
  it("should send the appRef filter on listCalls and return each record's appRef", async function () {
    // Arrange
    const { Calls } = await import("../src/Calls");
    const appRef = "11111111-1111-1111-1111-111111111111";

    const record = new pb.CallDetailRecord();
    record.setRef("00000000-0000-0000-0000-000000000000");
    record.setAppRef(appRef);
    const response = new pb.ListCallsResponse();
    response.setItemsList([record]);

    let sent: { getAppRef(): string } | undefined;
    const client = {
      listCalls: (
        req: { getAppRef(): string },
        _metadata: unknown,
        callback: (err: Error | null, res: unknown) => void
      ) => {
        sent = req;
        callback(null, response);
      }
    };

    const fonosterClient = {
      getCallsClient: () => client,
      getMetadata: () => ({})
    };

    // Act
    const calls = new Calls(fonosterClient as never);
    const result = await calls.listCalls({ appRef, pageSize: 10 });

    // Assert
    expect(sent?.getAppRef()).to.equal(appRef);
    expect(result.items[0].appRef).to.equal(appRef);
  });

  it("endCall sends EndCallRequest with the ref and resolves with nothing", async function () {
    // Arrange
    const { Calls } = await import("../src/Calls");
    const ref = "9d7a9b63-9a8d-4150-a2b9-0df3301a4944";
    let sent: pb.EndCallRequest | undefined;
    const client = {
      endCall: (
        req: pb.EndCallRequest,
        _metadata: unknown,
        callback: (err: Error | null, res: unknown) => void
      ) => {
        sent = req;
        callback(null, new Empty());
      }
    };
    const calls = new Calls({
      getCallsClient: () => client,
      getMetadata: () => ({})
    } as never);

    // Act
    const result = await calls.endCall(ref);

    // Assert
    expect(sent).to.be.instanceOf(pb.EndCallRequest);
    expect(sent?.getRef()).to.equal(ref);
    expect(result).to.equal(undefined);
  });

  it("endCall rejects with the API's error", async function () {
    // Arrange
    const { Calls } = await import("../src/Calls");
    const client = {
      endCall: (
        _req: unknown,
        _metadata: unknown,
        callback: (err: Error | null, res: unknown) => void
      ) =>
        callback(
          Object.assign(new Error("Call not found: x"), { code: 5 }),
          null
        )
    };
    const calls = new Calls({
      getCallsClient: () => client,
      getMetadata: () => ({})
    } as never);

    // Act and assert
    await expect(
      calls.endCall("9d7a9b63-9a8d-4150-a2b9-0df3301a4944")
    ).to.be.rejectedWith("Call not found");
  });
});
