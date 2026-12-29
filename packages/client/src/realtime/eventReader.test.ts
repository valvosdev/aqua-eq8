import { expect, test } from "vitest";
import { createEventReader } from "./eventReader";

const text = 'event: device\ndata: {"a":1}\n\n: a comment\nevent: ping\ndata: {}\n\ndata: one\ndata:two\n\nevent: nothing\n\n';
const events = [
  { name: "device", data: '{"a":1}' },
  { name: "ping", data: "{}" },
  { name: "message", data: "one\ntwo" },
];

test.each(["\n", "\r\n"])("reads events cut at any place, lines ending in %j", (end) => {
  const all = text.replaceAll("\n", end);
  for (let cut = 0; cut <= all.length; cut++) {
    const read = createEventReader();
    expect([...read(all.slice(0, cut)), ...read(all.slice(cut))], `cut at ${cut}`).toEqual(events);
  }
});

test("an unfinished event waits", () => {
  const read = createEventReader();
  expect(read("event: device\ndata: {}\n")).toEqual([]);
  expect(read("\n")).toEqual([{ name: "device", data: "{}" }]);
});
