/** Every key the app adds, in the order the Keyboard shortcuts dialog lists them. */
export const SHORTCUTS = {
  nextPane: "F6",
  previousPane: "Shift+F6",
  summary: "Alt+S",
  networkSpeed: "Alt+R",
  help: "Ctrl+/",
  pinLayout: "Alt+P",
  openCapture: "Ctrl+O",
  openRecentCapture: "Ctrl+Shift+O",
} as const;

export const SHORTCUT_HELP: readonly { keys: string; does: string }[] = [
  { keys: SHORTCUTS.nextPane, does: "Go to the next pane" },
  { keys: SHORTCUTS.previousPane, does: "Go to the previous pane" },
  { keys: SHORTCUTS.openCapture, does: "Open a capture file" },
  { keys: SHORTCUTS.openRecentCapture, does: "Open a capture file you opened before" },
  { keys: "Tab / Shift+Tab", does: "Move between the controls of a pane" },
  { keys: SHORTCUTS.summary, does: "Read out a summary of this page" },
  { keys: SHORTCUTS.networkSpeed, does: "Read out the network speed now" },
  { keys: SHORTCUTS.help, does: "Show this list" },
  { keys: "Arrows, Home, End, Page Up, Page Down", does: "Move inside a list, tree, grid or graph" },
  { keys: "Type a name", does: "Jump to it in a graph or list" },
  { keys: "Enter or Space", does: "Open the details of what is active" },
  { keys: "Escape", does: "Close the details, a menu or a dialog" },
  { keys: "Shift+F10 or the Menu key", does: "Open the menu of the active device" },
  { keys: SHORTCUTS.pinLayout, does: "Nervefield: hold every node where it is, or let go" },
  { keys: "Shift+Arrows", does: "Nervefield: move the active device and hold it there" },
  { keys: "Ctrl+Arrows", does: "Nervefield: move the view" },
  { keys: "Delete", does: "Nervefield: let go of the active device" },
];
