// WHAT AN AGENT CAN DO WITH A MAP — its agent half: what an open of a map shows, its Outline face, and its tools. An
// agent reads a map as its OUTLINE (outline.ts — a Markdown list, a keeper in bold) and holds an idea by its ID, which
// never changes while the idea lives. It adds ideas as an outline of its own under any idea, rewrites an idea's words,
// rings or marks ideas, moves them and takes them away. Every act is the map's cell written once: one change the
// person can undo, apart from their own undo. An act never writes the sheet's size: the desk that shows the map does.

import {
  type AgentActApi,
  type AgentHalf,
  type AgentReadApi,
  type AgentToolInput,
  AgentToolRefusal,
  freshSeed,
} from "@vibefield/plugin-sdk/desk";
import { MAP_CELL_MAX, MAP_IDEAS_MAX } from "./ids";
import {
  cloneMap,
  countUnder,
  decodeMap,
  depthOf,
  encodeMap,
  ideaOf,
  type MindMap,
  order,
  setOwnText,
} from "./model";
import { canDrop, dropTo, isFull, layTrees, markIdeas, quote, takeBranches } from "./ops";
import { oneLine, outlineOf, treesFromText } from "./outline";

/** The tools' names: the manifest declares each, and `vibefield-plugin check` holds the two to each other. */
export const MAP_TOOL = {
  read: "read_map",
  add: "add_ideas",
  edit: "edit_idea",
  mark: "mark_ideas",
  move: "move_ideas",
  remove: "remove_ideas",
} as const;

/** The most an open's summary and an outline answer hold, characters. */
const SUMMARY_CHARS = 2_000;
const OUTLINE_CHARS = 40_000;
/** The most ideas `read_map` lists by id in one answer. */
const LIST_IDEAS = 400;

const refuse = (words: string): never => {
  throw new AgentToolRefusal(words);
};

/** The map an object's props hold. */
export const mapOf = (api: AgentReadApi): MindMap => {
  const props = api.props();
  const cell = props["map"];
  const seed = props["seed"];
  return decodeMap(typeof cell === "string" ? cell : "", typeof seed === "number" ? seed : 0);
};
const land = (api: AgentActApi, map: MindMap): void => {
  const cell = encodeMap(map);
  if (cell.length > MAP_CELL_MAX) refuse("This map is full: take some ideas away first.");
  api.setProps({ map: cell });
};

const idOf = (v: unknown, map: MindMap, name: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || !map.ideas.has(v))
    return refuse(
      `\`${name}\` is an idea's id, as \`${MAP_TOOL.read}\` lists them. This map has no idea ${String(v)}.`,
    );
  return v;
};
const idsOf = (v: unknown, map: MindMap): number[] => {
  if (!Array.isArray(v) || v.length === 0)
    return refuse(`\`ids\` is a list of ideas' ids, as \`${MAP_TOOL.read}\` lists them.`);
  return v.map((id) => idOf(id, map, "ids"));
};

/** A map's agent half; `fresh` is a seed for an idea just written (the kit's unless a test says). */
export function mapAgent(fresh: () => number = freshSeed): AgentHalf {
  return {
    summary: (api) => {
      const map = mapOf(api);
      const outline = outlineOf(map);
      return {
        ideas: map.ideas.size,
        centre: oneLine(ideaOf(map, map.root).ink.text),
        outline:
          outline.length <= SUMMARY_CHARS ? outline : `${outline.slice(0, SUMMARY_CHARS - 1)}…`,
      };
    },
    faces: { outline: (api) => outlineOf(mapOf(api)).slice(0, OUTLINE_CHARS) },
    read: {
      [MAP_TOOL.read]: (api) => {
        const map = mapOf(api);
        const all = order(map);
        const listed = all.slice(0, LIST_IDEAS).map((id) => {
          const i = ideaOf(map, id);
          return {
            id,
            text: oneLine(i.ink.text),
            ...(i.parent === 0 ? {} : { under: i.parent }),
            depth: depthOf(map, id),
            ...(i.ring ? { ring: true } : {}),
            ...(i.fold && i.kids.length > 0 ? { folded: countUnder(map, id) } : {}),
          };
        });
        return {
          outline: outlineOf(map).slice(0, OUTLINE_CHARS),
          centre: map.root,
          ideas: listed,
          ...(all.length > listed.length ? { more: all.length - listed.length } : {}),
        };
      },
    },
    act: {
      [MAP_TOOL.add]: (api, input: AgentToolInput) => {
        const map = cloneMap(mapOf(api));
        const under = input["under"] === undefined ? map.root : idOf(input["under"], map, "under");
        const text = input["outline"];
        if (typeof text !== "string" || text.trim() === "")
          return refuse(
            "Give the ideas as `outline`: a line each, indented under the idea they belong to.",
          );
        const trees = treesFromText(text);
        if (trees.length === 0) return refuse("That outline holds no words.");
        if (isFull(map))
          return refuse(`A map holds at most ${MAP_IDEAS_MAX} ideas, and this one is full.`);
        const parent = ideaOf(map, under);
        if (parent.fold) parent.fold = false;
        const laid = layTrees(map, under, trees, undefined, fresh);
        land(api, map);
        return {
          value: { added: laid.count, ids: laid.made },
          changed: `Added ${laid.count === 1 ? "an idea" : `${laid.count} ideas`} under ${quote(map, under)}`,
        };
      },
      [MAP_TOOL.edit]: (api, input) => {
        const map = cloneMap(mapOf(api));
        const id = idOf(input["id"], map, "id");
        const words = input["text"];
        if (typeof words !== "string") return refuse("Say the idea's new words with `text`.");
        const text = oneLine(words);
        if (text === "" && id !== map.root)
          return refuse(`An idea has words. To take it away, use \`${MAP_TOOL.remove}\`.`);
        const idea = ideaOf(map, id);
        const was = quote(map, id);
        if (idea.ink.text === text) return { value: { id, text } };
        // written again in the idea's own hand: no seed is stored, and its marks go with its old words
        setOwnText(idea, text);
        land(api, map);
        return { value: { id, text }, changed: `Changed ${was} to ${quote(map, id)}` };
      },
      [MAP_TOOL.mark]: (api, input) => {
        const map = cloneMap(mapOf(api));
        const ids = idsOf(input["ids"], map);
        const said: string[] = [];
        const want = (name: string): boolean | undefined => {
          const v = input[name];
          if (v === undefined) return undefined;
          if (typeof v !== "boolean") return refuse(`\`${name}\` is true or false.`);
          return v;
        };
        const ring = want("ring");
        if (ring !== undefined) {
          for (const id of ids) ideaOf(map, id).ring = ring && ideaOf(map, id).ink.text !== "";
          said.push(ring ? "ringed" : "not ringed");
        }
        for (const field of ["highlight", "strike", "underline"] as const) {
          const on = want(field);
          if (on === undefined) continue;
          // each idea alone: on where it is asked on, off where it is asked off, whatever the others carry
          for (const id of ids) {
            const now = markIdeas(cloneMap(map), [id], field);
            if (now !== undefined && now.on === on) markIdeas(map, [id], field);
          }
          said.push(
            on
              ? field === "strike"
                ? "struck through"
                : field === "underline"
                  ? "underlined"
                  : "highlighted"
              : `not ${field === "strike" ? "struck through" : field === "underline" ? "underlined" : "highlighted"}`,
          );
        }
        if (said.length === 0)
          return refuse(
            "Say how to mark the ideas: `ring`, `highlight`, `strike` or `underline`, true or false.",
          );
        land(api, map);
        return {
          value: { marked: ids.length },
          changed: `Marked ${ids.length === 1 ? quote(map, ids[0] as number) : `${ids.length} ideas`}: ${said.join(", ")}`,
        };
      },
      [MAP_TOOL.move]: (api, input) => {
        const map = cloneMap(mapOf(api));
        const ids = idsOf(input["ids"], map);
        const under = idOf(input["under"], map, "under");
        const before =
          input["before"] === undefined ? undefined : idOf(input["before"], map, "before");
        if (before !== undefined && ideaOf(map, before).parent !== under)
          return refuse(`Idea ${before} does not stand under idea ${under}.`);
        const drop =
          before === undefined
            ? ({ id: under, where: "under" } as const)
            : ({ id: before, where: "before" } as const);
        if (!canDrop(map, ids, drop))
          return refuse(
            "Those ideas cannot go there: an idea never goes under itself, and the centre stays.",
          );
        dropTo(map, ids, drop, false, fresh);
        land(api, map);
        return {
          value: { moved: ids.length },
          changed: `Moved ${ids.length === 1 ? quote(map, ids[0] as number) : `${ids.length} ideas`} under ${quote(map, under)}`,
        };
      },
      [MAP_TOOL.remove]: (api, input) => {
        const map = cloneMap(mapOf(api));
        const ids = idsOf(input["ids"], map);
        const first = ids.length === 1 ? quote(map, ids[0] as number) : undefined;
        const taken = takeBranches(
          map,
          order(map).filter((id) => ids.includes(id)),
        );
        if (taken === undefined)
          return refuse("The centre stays: a map always has one. Change its words instead.");
        land(api, map);
        return {
          value: { removed: taken.gone },
          changed: `Took away ${first ?? `${taken.tops} ideas`}${taken.gone > taken.tops ? ` and the ${taken.gone - taken.tops} under ${taken.tops === 1 ? "it" : "them"}` : ""}`,
        };
      },
    },
  };
}
