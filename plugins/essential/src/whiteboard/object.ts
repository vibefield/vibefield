import { engineObject } from "@vibefield/plugin-sdk/desk";
import { WHITEBOARD_TYPE } from "../ids";
import { whiteboardAgent } from "./agent";

/** THE BINDING the whiteboard's row names: the engine draws it, and this is what an agent can do with it. */
export const whiteboard = engineObject(WHITEBOARD_TYPE, whiteboardAgent);
