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
import { expect } from "chai";
import { createSandbox, SinonStub } from "sinon";
import { stubClient } from "../helpers";

const sandbox = createSandbox();

// The module itself, not an import's copy of it: the commands read the prompts from here
const prompts = require("@inquirer/prompts");

describe("@ctl[sipnet:trunks] --rewrite-from-with-number", function () {
  let createTrunk: SinonStub;
  let updateTrunk: SinonStub;

  beforeEach(function () {
    stubClient(sandbox);
    // The prompts answer themselves: no ACL, no outbound URI, formats left as is, Ready
    const answer = (name: string, fn: (message: string) => unknown) =>
      sandbox
        .stub(prompts, name)
        .get(() => async (config: { message: string }) => fn(config.message));
    answer("input", () => "acme.pstn.fonoster.com");
    answer("select", (message) =>
      message.endsWith("number format") ? "NUMBER_FORMAT_UNSPECIFIED" : null
    );
    answer("confirm", (message) => message === "Ready?");
    sandbox
      .stub(SDK.Acls.prototype, "listAcls")
      .resolves({ items: [], nextPageToken: "" });
    sandbox
      .stub(SDK.Credentials.prototype, "listCredentials")
      .resolves({ items: [], nextPageToken: "" });
    sandbox
      .stub(SDK.Trunks.prototype, "getTrunk")
      .resolves({ ref: "trunk-1", name: "Acme" } as never);
    createTrunk = sandbox
      .stub(SDK.Trunks.prototype, "createTrunk")
      .resolves({ ref: "trunk-1" });
    updateTrunk = sandbox
      .stub(SDK.Trunks.prototype, "updateTrunk")
      .resolves({ ref: "trunk-1" });
  });

  afterEach(function () {
    sandbox.restore();
  });

  it("create sends false with --no-rewrite-from-with-number and nothing without the flag", async function () {
    // Act
    const off = await runCommand([
      "sipnet:trunks:create",
      "--no-rewrite-from-with-number"
    ]);
    const plain = await runCommand(["sipnet:trunks:create"]);

    // Assert
    expect(off.error).to.be.undefined;
    expect(plain.error).to.be.undefined;
    expect(createTrunk.firstCall.args[0].rewriteFromWithNumber).to.equal(false);
    expect(createTrunk.secondCall.args[0]).to.not.have.property(
      "rewriteFromWithNumber"
    );
    expect(plain.stdout).to.contain("Done!");
  });

  it("update sends the flag's value and nothing without a flag", async function () {
    // Act
    const on = await runCommand([
      "sipnet:trunks:update",
      "trunk-1",
      "--rewrite-from-with-number"
    ]);
    const off = await runCommand([
      "sipnet:trunks:update",
      "trunk-1",
      "--no-rewrite-from-with-number"
    ]);
    const plain = await runCommand(["sipnet:trunks:update", "trunk-1"]);

    // Assert
    expect([on.error, off.error, plain.error]).to.deep.equal([
      undefined,
      undefined,
      undefined
    ]);
    expect(updateTrunk.firstCall.args[0].rewriteFromWithNumber).to.equal(true);
    expect(updateTrunk.secondCall.args[0].rewriteFromWithNumber).to.equal(
      false
    );
    expect(updateTrunk.thirdCall.args[0]).to.not.have.property(
      "rewriteFromWithNumber"
    );
  });
});
