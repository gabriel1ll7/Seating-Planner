import { atom } from "jotai";
import type Konva from "konva";

// The mounted canvas stage, or null. Transient, never persisted.
export const stageAtom = atom(null as Konva.Stage | null);
