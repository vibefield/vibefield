import { engineObject } from "@vibefield/plugin-sdk/desk";
import { NOTE_TYPE } from "../ids";
import { noteAgent } from "./agent";

/** THE BINDING the note's row names: the engine draws it, and this is what an agent can do with it. */
export const note = engineObject(NOTE_TYPE, noteAgent);
