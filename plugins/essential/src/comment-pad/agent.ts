import {
  type AgentHalf,
  type AgentReadApi,
  decodeMarks,
  encodeMarks,
  withInkTools,
} from "@vibefield/plugin-sdk/desk";

// THE COMMENT PAD, for an agent (OB-2): its comments, read whole and added to one line at a time, and the three tools every
// written kind shares. The binding carries it (object.ts).

/** The most a pad's `text` holds (the manifest's own `maxLength`). */
const PAD_TEXT_MAX = 20_000;

/** The words an agent's read returns of a pad's writing: all of them. */
const padText = (api: AgentReadApi): string => {
  const text = api.props()["text"];
  return typeof text === "string" ? text : "";
};

const commentsOf = (text: string): number => (text === "" ? 0 : text.split("\n").length);

/** What an agent can do with a pad (OB-2): read its comments and add one, and the three tools every written kind shares
 * (IK, 2026-11-25: `withInkTools` — read_writing, edit_text, mark_text). `add_comment` writes the words and, where the pad
 * keeps marks, the marks they hold, read against the words already there: the seeds it leaves are those lines' own, each
 * still in its own hand, and a new line draws from the pad's `seed` and is written unmarked — so no mark a stale cell
 * carried past its words lands on the new line. */
export const commentPadAgent: AgentHalf = withInkTools(
  {
    summary: (api) => {
      const text = padText(api);
      return { comments: commentsOf(text), text: text.slice(0, 2_000) };
    },
    faces: { words: padText },
    read: { read_text: (api) => ({ text: padText(api) }) },
    act: {
      add_comment: (api, input) => {
        const line = String(input["text"]).replaceAll("\n", " ");
        const was = padText(api);
        const text = was === "" ? line : `${was}\n${line}`;
        if (text.length > PAD_TEXT_MAX) throw new Error("this pad is full");
        const props = api.props();
        const stored = props["marks"];
        api.setProps({
          text,
          ...("marks" in props
            ? { marks: encodeMarks(decodeMarks(typeof stored === "string" ? stored : "", was)) }
            : {}),
        });
        return { value: { comments: commentsOf(text) }, changed: "Added a comment" };
      },
    },
  },
  { max: PAD_TEXT_MAX, noun: "pad" },
);
