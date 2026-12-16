import { engineObject } from "@vibefield/plugin-sdk/desk";
import { IMAGE_TYPE } from "../ids";
import { imageAgent } from "./agent";

/** THE BINDING the image's row names: the engine draws it, and this is what an agent can do with it. */
export const image = engineObject(IMAGE_TYPE, imageAgent);
