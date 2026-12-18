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
import { screen, within } from "@testing-library/react";
import { useState } from "react";
import { cloudCapabilities } from "~/lib/fixtures";
import { WorkspaceProvider } from "~/lib/workspace";
import { fakeAuth, renderScreen } from "~/test/render";
import { testWorkspace } from "~/test/workspace";
import { sampleNumbers } from "../agents/fixtures";
import { readParameters } from "./test-call";
import { TestCallDrawer } from "./test-call-drawer";

const BAD_LINE = "Write each parameter as name=value.";

type Update = { status: string };

/** A TrackCall stream the test drives: push() sends a status, end() closes it. */
function controlledStream() {
  const queue: Update[] = [];
  let wake: (() => void) | undefined;
  let done = false;
  const stream = (async function* () {
    while (true) {
      if (queue.length) {
        yield queue.shift() as Update;
        continue;
      }
      if (done) return;
      await new Promise<void>((resolve) => (wake = resolve));
    }
  })();
  return {
    stream,
    push(status: string) {
      queue.push({ status });
      wake?.();
    },
    end() {
      done = true;
      wake?.();
    }
  };
}

/** Each call ends busy, so Call again shows. */
function idleCall() {
  return vi.fn().mockImplementation(async () => ({
    ref: "call-1",
    statusStream: (async function* () {
      yield { status: "BUSY" };
    })()
  }));
}

/** Lets the test close and reopen the drawer. */
function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Reopen
      </button>
      <TestCallDrawer
        number={open ? sampleNumbers[0] : undefined}
        appName="Acme Support"
        onOpenChange={setOpen}
        returnFocusTo={() => null}
      />
    </>
  );
}

function setup(createCall = idleCall()) {
  const sdk = {
    billing: { getCallsStatus: vi.fn().mockResolvedValue({ paused: false }) },
    calls: { createCall }
  };
  const view = renderScreen(
    <WorkspaceProvider value={testWorkspace}>
      <Harness />
    </WorkspaceProvider>,
    {
      auth: fakeAuth({ status: "signedIn", sdk: sdk as never }),
      capabilities: cloudCapabilities
    }
  );
  return { ...view, createCall };
}

async function openDrawer(user: ReturnType<typeof setup>["user"]) {
  const dialog = await screen.findByRole("dialog");
  await user.type(
    within(dialog).getByLabelText("Number to call"),
    "+18095550100"
  );
  return dialog;
}

const toggle = (dialog: HTMLElement) =>
  within(dialog).getByRole("button", { name: "Parameters" });

describe("readParameters", () => {
  it("reads one name=value per line, trims, skips blank lines and keeps the last value of a repeated name", () => {
    expect(
      readParameters(
        " name = Ana \n\nurl=https://example.com/?a=b\nnote=\nname=Bo"
      )
    ).toEqual({
      parameters: { name: "Bo", url: "https://example.com/?a=b", note: "" }
    });
    expect(readParameters("")).toEqual({ parameters: {} });
    expect(readParameters("  \n\n ")).toEqual({ parameters: {} });
  });

  it("splits on the first = and allows an empty value", () => {
    expect(readParameters("a=b=c\nempty=")).toEqual({
      parameters: { a: "b=c", empty: "" }
    });
  });

  it("refuses a line without = or with an empty name", () => {
    expect(readParameters("name=Ana\n15000")).toEqual({ error: true });
    expect(readParameters("=15000")).toEqual({ error: true });
    expect(readParameters(" = x")).toEqual({ error: true });
  });
});

describe("Test call: Parameters", () => {
  it("opens closed, and keeps the text when the section is closed and opened again", async () => {
    const { user } = setup();
    const dialog = await screen.findByRole("dialog");
    const button = toggle(dialog);
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(
      within(dialog).queryByRole("textbox", { name: "Parameters" })
    ).toBeNull();

    await user.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const box = within(dialog).getByRole("textbox", { name: "Parameters" });
    const controlled = document.getElementById(
      button.getAttribute("aria-controls") ?? ""
    );
    expect(controlled).toContainElement(box);
    expect(box).toHaveValue("");
    expect(box).not.toHaveAttribute("placeholder");
    expect(box).toHaveAccessibleDescription(
      "Sent to the app when the call starts. One per line, as name=value."
    );
    await user.type(box, "name=Ana{Enter}amount=1");
    expect(box).toHaveValue("name=Ana\namount=1");

    await user.click(button);
    expect(
      within(dialog).queryByRole("textbox", { name: "Parameters" })
    ).toBeNull();
    await user.click(button);
    expect(
      within(dialog).getByRole("textbox", { name: "Parameters" })
    ).toHaveValue("name=Ana\namount=1");
  });

  it("sends the parameters as metadata, also when the section is closed", async () => {
    const { user, createCall } = setup();
    const dialog = await openDrawer(user);
    await user.click(toggle(dialog));
    await user.type(
      within(dialog).getByRole("textbox", { name: "Parameters" }),
      "name=Juan Pérez{Enter}amount=15000"
    );
    await user.click(within(dialog).getByRole("button", { name: "Call" }));
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(1));
    expect(createCall.mock.calls[0][0]).toEqual({
      from: expect.any(String),
      to: "+18095550100",
      appRef: sampleNumbers[0].appRef,
      metadata: { name: "Juan Pérez", amount: "15000" }
    });

    // Closed, the box still counts.
    await user.click(toggle(dialog));
    await user.click(
      await within(dialog).findByRole("button", { name: "Call again" })
    );
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(2));
    expect(createCall.mock.calls[1][0].metadata).toEqual({
      name: "Juan Pérez",
      amount: "15000"
    });
  });

  it("sends no metadata when there are no parameters", async () => {
    const { user, createCall } = setup();
    const dialog = await openDrawer(user);
    // Never opened.
    await user.click(within(dialog).getByRole("button", { name: "Call" }));
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(1));
    expect(createCall.mock.calls[0][0]).not.toHaveProperty("metadata");

    // Only blank lines.
    await user.click(toggle(dialog));
    await user.type(
      within(dialog).getByRole("textbox", { name: "Parameters" }),
      "  {Enter}{Enter} "
    );
    await user.click(
      await within(dialog).findByRole("button", { name: "Call again" })
    );
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(2));
    expect(createCall.mock.calls[1][0]).not.toHaveProperty("metadata");
  });

  it("places no call on a bad line, opens the section and shows the message", async () => {
    const { user, createCall } = setup();
    const dialog = await openDrawer(user);
    await user.click(toggle(dialog));
    const box = within(dialog).getByRole("textbox", { name: "Parameters" });
    await user.type(box, "name=Juan Pérez{Enter}15000");
    await user.click(toggle(dialog));

    await user.click(within(dialog).getByRole("button", { name: "Call" }));
    expect(createCall).not.toHaveBeenCalled();
    expect(toggle(dialog)).toHaveAttribute("aria-expanded", "true");
    const reopened = within(dialog).getByRole("textbox", {
      name: "Parameters"
    });
    expect(reopened).toHaveValue("name=Juan Pérez\n15000");
    const alert = within(dialog).getByRole("alert");
    expect(alert).toHaveTextContent(BAD_LINE);
    expect(reopened).toHaveAccessibleDescription(
      expect.stringContaining(BAD_LINE)
    );

    await user.clear(reopened);
    await user.type(reopened, "=15000");
    await user.click(within(dialog).getByRole("button", { name: "Call" }));
    expect(createCall).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("alert")).toHaveTextContent(BAD_LINE);

    await user.clear(reopened);
    await user.type(reopened, "amount=15000");
    await user.click(within(dialog).getByRole("button", { name: "Call" }));
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(1));
    expect(within(dialog).queryByText(BAD_LINE)).toBeNull();
  });

  it("makes the box read-only during the call, and Call again sends the edited parameters", async () => {
    const first = controlledStream();
    const createCall = vi
      .fn()
      .mockResolvedValueOnce({ ref: "call-1", statusStream: first.stream })
      .mockResolvedValue({
        ref: "call-2",
        statusStream: (async function* () {})()
      });
    const { user } = setup(createCall);
    const dialog = await openDrawer(user);
    await user.click(toggle(dialog));
    const box = within(dialog).getByRole("textbox", { name: "Parameters" });
    await user.type(box, "name=Ana");
    await user.click(within(dialog).getByRole("button", { name: "Call" }));

    first.push("ANSWER");
    await within(dialog).findByText("Answered");
    expect(box).toHaveAttribute("readonly");

    first.end();
    await within(dialog).findByText("Call ended");
    expect(box).not.toHaveAttribute("readonly");
    await user.clear(box);
    await user.type(box, "name=Bo");
    await user.click(
      within(dialog).getByRole("button", { name: "Call again" })
    );
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(2));
    expect(createCall.mock.calls[1][0].metadata).toEqual({ name: "Bo" });
  });

  it("starts closed and empty each time the drawer opens", async () => {
    const { user } = setup();
    let dialog = await screen.findByRole("dialog");
    await user.click(toggle(dialog));
    await user.type(
      within(dialog).getByRole("textbox", { name: "Parameters" }),
      "name=Ana"
    );
    await user.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Reopen" }));
    dialog = await screen.findByRole("dialog");
    expect(toggle(dialog)).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle(dialog));
    expect(
      within(dialog).getByRole("textbox", { name: "Parameters" })
    ).toHaveValue("");
  });
});
