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

const NO_NAME = "Give this parameter a name.";
const USED = "This name is already used.";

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
    calls: { createCall, endCall: vi.fn().mockResolvedValue(undefined) }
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

const nameField = (dialog: HTMLElement, n: number) =>
  within(dialog).getByRole("textbox", { name: `Parameter ${n} name` });

const valueField = (dialog: HTMLElement, n: number) =>
  within(dialog).getByRole("textbox", { name: `Parameter ${n} value` });

/** Opens Parameters (when closed) and adds a row per [name, value]. */
async function addRows(
  user: ReturnType<typeof setup>["user"],
  dialog: HTMLElement,
  rows: [string, string][]
) {
  if (toggle(dialog).getAttribute("aria-expanded") === "false")
    await user.click(toggle(dialog));
  const start =
    within(dialog).queryAllByRole("textbox", { name: /^Parameter \d+ name$/ })
      .length + 1;
  for (const [i, [name, value]] of rows.entries()) {
    await user.click(
      within(dialog).getByRole("button", { name: "+ Add parameter" })
    );
    if (name) await user.type(nameField(dialog, start + i), name);
    if (value) await user.type(valueField(dialog, start + i), value);
  }
}

const row = (name: string, value: string) => ({ name, value });

describe("readParameters", () => {
  it("reads each row's trimmed name and value and skips empty rows", () => {
    expect(
      readParameters([
        row(" name ", " Ana "),
        row("", ""),
        row("  ", " "),
        row("amount", "15000")
      ])
    ).toEqual({ parameters: { name: "Ana", amount: "15000" } });
    expect(readParameters([])).toEqual({ parameters: {} });
  });

  it("allows an empty value and any text in a value", () => {
    expect(
      readParameters([row("note", ""), row("url", "https://example.com/?a=b")])
    ).toEqual({ parameters: { note: "", url: "https://example.com/?a=b" } });
    // Names Object.prototype has are ordinary names.
    const read = readParameters([
      row("constructor", "x"),
      row("__proto__", "y")
    ]);
    expect(read).not.toHaveProperty("errors");
    expect(Object.entries((read as { parameters: object }).parameters)).toEqual(
      [
        ["constructor", "x"],
        ["__proto__", "y"]
      ]
    );
  });

  it("refuses a row with a value and no name, and a repeated name", () => {
    expect(
      readParameters([row("name", "Ana"), row("", "15000"), row("name", "Bo")])
    ).toEqual({ errors: { 1: NO_NAME, 2: USED } });
  });
});

describe("Test call: Parameters", () => {
  it("opens closed, adds and removes rows, and keeps them when the section is closed and opened again", async () => {
    const { user } = setup();
    const dialog = await screen.findByRole("dialog");
    const button = toggle(dialog);
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(within(dialog).queryByText("No parameters.")).toBeNull();

    await user.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const controlled = document.getElementById(
      button.getAttribute("aria-controls") ?? ""
    );
    expect(controlled).toHaveTextContent(
      "Sent to the app when the call starts, as text."
    );
    expect(within(dialog).getByText("No parameters.")).toBeVisible();

    const add = within(dialog).getByRole("button", { name: "+ Add parameter" });
    await user.click(add);
    await user.click(add);
    expect(nameField(dialog, 1)).toHaveValue("");
    expect(nameField(dialog, 2)).toHaveFocus();
    expect(
      within(dialog).getByRole("table", { name: "Parameters" })
    ).toBeVisible();
    expect(valueField(dialog, 1)).not.toHaveAttribute("placeholder");

    await user.type(nameField(dialog, 1), "name");
    await user.type(valueField(dialog, 1), "Ana{Enter}");
    await user.type(nameField(dialog, 2), "drop");
    await user.click(
      within(dialog).getByRole("button", { name: "Remove parameter 2" })
    );
    expect(
      within(dialog).queryByRole("textbox", { name: "Parameter 2 name" })
    ).toBeNull();

    await user.click(button);
    expect(
      within(dialog).queryByRole("table", { name: "Parameters" })
    ).toBeNull();
    await user.click(button);
    expect(nameField(dialog, 1)).toHaveValue("name");
    expect(valueField(dialog, 1)).toHaveValue("Ana");
  });

  it("sends the parameters as metadata, also when the section is closed", async () => {
    const { user, createCall } = setup();
    const dialog = await openDrawer(user);
    await addRows(user, dialog, [
      ["name", "Juan Pérez"],
      ["amount", "15000"]
    ]);
    await user.click(within(dialog).getByRole("button", { name: "Call" }));
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(1));
    expect(createCall.mock.calls[0][0]).toEqual({
      from: expect.any(String),
      to: "+18095550100",
      appRef: sampleNumbers[0].appRef,
      metadata: { name: "Juan Pérez", amount: "15000" }
    });

    // Closed, the rows still count.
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

    // Only empty rows.
    await addRows(user, dialog, [
      ["", ""],
      ["", ""]
    ]);
    await user.click(
      await within(dialog).findByRole("button", { name: "Call again" })
    );
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(2));
    expect(createCall.mock.calls[1][0]).not.toHaveProperty("metadata");
  });

  it("places no call on a bad row, opens the section and shows the message", async () => {
    const { user, createCall } = setup();
    const dialog = await openDrawer(user);
    await addRows(user, dialog, [
      ["name", "Juan Pérez"],
      ["", "15000"],
      ["name", "Bo"]
    ]);
    await user.click(toggle(dialog));

    await user.click(within(dialog).getByRole("button", { name: "Call" }));
    expect(createCall).not.toHaveBeenCalled();
    expect(toggle(dialog)).toHaveAttribute("aria-expanded", "true");
    expect(valueField(dialog, 2)).toHaveValue("15000");
    const alerts = within(dialog).getAllByRole("alert");
    expect(alerts.map((a) => a.textContent)).toEqual([NO_NAME, USED]);
    expect(nameField(dialog, 2)).toHaveAccessibleDescription(NO_NAME);
    expect(nameField(dialog, 2)).toHaveAttribute("aria-invalid", "true");
    expect(nameField(dialog, 3)).toHaveAccessibleDescription(USED);

    await user.type(nameField(dialog, 2), "amount");
    await user.click(
      within(dialog).getByRole("button", { name: "Remove parameter 3" })
    );
    await user.click(within(dialog).getByRole("button", { name: "Call" }));
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(1));
    expect(createCall.mock.calls[0][0].metadata).toEqual({
      name: "Juan Pérez",
      amount: "15000"
    });
    expect(within(dialog).queryByText(NO_NAME)).toBeNull();
  });

  it("makes the rows read-only during the call, and Call again sends the edited parameters", async () => {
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
    await addRows(user, dialog, [["name", "Ana"]]);
    await user.click(within(dialog).getByRole("button", { name: "Call" }));

    first.push("ANSWER");
    await within(dialog).findByText("Answered");
    expect(nameField(dialog, 1)).toHaveAttribute("readonly");
    expect(valueField(dialog, 1)).toHaveAttribute("readonly");
    expect(
      within(dialog).queryByRole("button", { name: "+ Add parameter" })
    ).toBeNull();
    expect(
      within(dialog).queryByRole("button", { name: "Remove parameter 1" })
    ).toBeNull();

    first.end();
    await within(dialog).findByText("Call ended");
    expect(valueField(dialog, 1)).not.toHaveAttribute("readonly");
    await user.clear(valueField(dialog, 1));
    await user.type(valueField(dialog, 1), "Bo");
    await user.click(
      within(dialog).getByRole("button", { name: "Call again" })
    );
    await vi.waitFor(() => expect(createCall).toHaveBeenCalledTimes(2));
    expect(createCall.mock.calls[1][0].metadata).toEqual({ name: "Bo" });
  });

  it("starts closed with no rows each time the drawer opens", async () => {
    const { user } = setup();
    let dialog = await screen.findByRole("dialog");
    await addRows(user, dialog, [["name", "Ana"]]);
    await user.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Reopen" }));
    dialog = await screen.findByRole("dialog");
    expect(toggle(dialog)).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle(dialog));
    expect(within(dialog).getByText("No parameters.")).toBeVisible();
  });
});
