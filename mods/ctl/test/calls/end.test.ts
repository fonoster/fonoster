/**
 * Copyright (C) 2026 by Fonoster Inc (https://fonoster.com)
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
import * as SDK from "@fonoster/sdk";
import { runCommand } from "@oclif/test";
import * as chai from "chai";
import { expect } from "chai";
import { createSandbox } from "sinon";
import sinonChai from "sinon-chai";
import { stubClient } from "../helpers";

chai.use(sinonChai);
const sandbox = createSandbox();

describe("@ctl[sipnet:calls:end]", function () {
  beforeEach(function () {
    stubClient(sandbox);
  });

  afterEach(function () {
    sandbox.restore();
  });

  it("ends the call and prints Done!", async function () {
    const end = sandbox.stub(SDK.Calls.prototype, "endCall").resolves();

    const { stdout } = await runCommand([
      "sipnet:calls:end",
      "9d7a9b63-9a8d-4150-a2b9-0df3301a4944"
    ]);

    expect(end).to.have.been.calledOnceWithExactly(
      "9d7a9b63-9a8d-4150-a2b9-0df3301a4944"
    );
    expect(stdout).to.contain("Done!");
  });
});
