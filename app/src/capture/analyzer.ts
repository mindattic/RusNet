import type { FrameMeta, FrameSummary } from "./dissect/dissector";

/** What an analyzer gets when a capture opens. */
export interface AnalyzerContext {
  /** Sends a result out under the analyzer's name and this topic, replacing the topic's last one. */
  publish(topic: string, value: unknown): void;
}

/** An analyzer's state for one capture. */
export interface AnalyzerRun {
  /** Every frame once, in capture order. */
  frame(meta: FrameMeta, summary: FrameSummary): void;
  /** The file's last frame was read, or the live capture stopped. */
  end?(): void;
}

/** The default export of a file in analyzers/: works across frames, where a dissector sees only one. */
export interface Analyzer {
  name: string;
  start(context: AnalyzerContext): AnalyzerRun;
}
