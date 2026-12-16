import { engineObject } from "@vibefield/plugin-sdk/desk";
import { MINI_MAT_TYPE } from "../ids";
import { miniMatAgent } from "./agent";

/** THE BINDING the mini mat's row names: the engine draws it, and this is what an agent can do with it. */
export const miniMat = engineObject(MINI_MAT_TYPE, miniMatAgent);
