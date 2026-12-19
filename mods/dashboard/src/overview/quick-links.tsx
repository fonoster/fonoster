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
import { Link } from "react-router-dom";
import {
  CodeBlocks,
  Dialpad,
  Lan,
  SmartToy,
  type MaterialIcon
} from "~/components/icons/material";
import { cn } from "~/lib/utils";
import { useWorkspace } from "~/lib/workspace";

type Tile = { label: string; icon: MaterialIcon; fill: string; tint: string };

const AGENT: Tile = {
  label: "Create an agent",
  icon: SmartToy,
  fill: "bg-link-green text-link-green-text",
  tint: "text-link-green-icon"
};

const LINKS: (Tile & { path: string })[] = [
  {
    label: "Connect your own bot",
    path: "apps/new",
    icon: CodeBlocks,
    fill: "bg-link-orange text-link-orange-text",
    tint: "text-link-orange-icon"
  },
  {
    label: "Add a number",
    path: "numbers?new=1",
    icon: Dialpad,
    fill: "bg-link-cyan text-link-cyan-text",
    tint: "text-link-cyan-icon"
  },
  {
    label: "Link a trunk",
    path: "trunks/new",
    icon: Lan,
    fill: "bg-link-gray text-link-gray-text",
    tint: "text-link-gray-icon"
  }
];

const tileClass = (fill: string) =>
  cn(
    "relative flex h-[92px] cursor-pointer flex-col items-start justify-between overflow-hidden rounded-xl p-4 text-left font-display text-sm font-medium outline-none transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring dark:hover:brightness-125",
    fill
  );

function TileContent({ label, icon: Icon, tint }: Tile) {
  return (
    <>
      <Icon
        className={cn(
          "pointer-events-none absolute -right-1 top-2 size-[92px] opacity-15",
          tint
        )}
      />
      <Icon className={cn("size-6", tint)} />
      <span className="relative">{label}</span>
    </>
  );
}

/** The Overview's colored shortcuts: the only place the accent colors are used. */
export function QuickLinks({ onCreateAgent }: { onCreateAgent: () => void }) {
  const base = `/w/${useWorkspace().ref}`;
  return (
    <section aria-label="Start here" className="flex flex-col gap-3">
      <h2 className="text-sm font-medium">Start here</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={onCreateAgent}
          className={tileClass(AGENT.fill)}
        >
          <TileContent {...AGENT} />
        </button>
        {LINKS.map(({ path, ...tile }) => (
          <Link
            key={path}
            to={`${base}/${path}`}
            className={tileClass(tile.fill)}
          >
            <TileContent {...tile} />
          </Link>
        ))}
      </div>
    </section>
  );
}
