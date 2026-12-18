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
import { TrunkApi } from "@fonoster/types";
import * as grpc from "@grpc/grpc-js";
import { expect } from "chai";
import { createSandbox, SinonStub } from "sinon";
import { createTrunk } from "../src/trunks/operations";
import { TEST_TOKEN } from "./testToken";

const sandbox = createSandbox();
const ACCESS_KEY_ID = "GRahn02s8tgdfghz72vb0fz538qpb5z35p";

describe("@sipnet[trunks/createTrunk]", function () {
  afterEach(() => sandbox.restore());

  // What sipnet's CreateTrunk sends to Routr's Trunk API for a request
  async function create(request: Record<string, unknown> = {}) {
    // Arrange
    const trunks = {
      createTrunk: sandbox.stub().resolves({ ref: "t-1" })
    } as unknown as TrunkApi;
    const metadata = new grpc.Metadata();
    metadata.set("token", TEST_TOKEN);
    metadata.set("accessKeyId", ACCESS_KEY_ID);
    const callback = sandbox.stub();

    // Act
    await createTrunk(trunks)(
      {
        metadata,
        request: {
          name: "Carrier",
          inboundUri: "carrier.example.com",
          uris: [
            {
              host: "sip.example.com",
              port: 5060,
              transport: "UDP",
              weight: 1,
              priority: 1
            }
          ],
          ...request
        }
      } as never,
      callback
    );

    expect(callback.firstCall.args).to.deep.equal([null, { ref: "t-1" }]);
    return (trunks.createTrunk as SinonStub).firstCall.args[0];
  }

  it("turns rewriteFromWithNumber on when the request leaves it out", async function () {
    const sent = await create();

    // Assert
    expect(sent.rewriteFromWithNumber).to.equal(true);
  });

  it("keeps rewriteFromWithNumber false when the request says so", async function () {
    const sent = await create({ rewriteFromWithNumber: false });

    // Assert
    expect(sent.rewriteFromWithNumber).to.equal(false);
  });

  it("keeps rewriteFromWithNumber true when the request says so", async function () {
    const sent = await create({ rewriteFromWithNumber: true });

    // Assert
    expect(sent.rewriteFromWithNumber).to.equal(true);
  });
});
