export interface ServerEvent {
  name: string;
  data: string;
}

/** Reads Server-Sent Events from pieces of text that may be cut anywhere. Returns the events completed by each piece. */
export function createEventReader() {
  let rest = "";
  let name = "";
  let data: string[] = [];

  return (piece: string): ServerEvent[] => {
    const events: ServerEvent[] = [];
    rest += piece;
    // A "\r" at the end may be half of a "\r\n".
    const lines = rest.split(/\r\n|\n|\r(?!$)/);
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "") {
        if (data.length > 0) events.push({ name: name || "message", data: data.join("\n") });
        name = "";
        data = [];
        continue;
      }
      const colon = line.indexOf(":");
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") name = value;
      if (field === "data") data.push(value);
    }
    return events;
  };
}
