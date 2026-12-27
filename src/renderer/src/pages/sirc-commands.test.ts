import { describe, expect, it } from "vitest";
import { SIRCCOMMAND_HELP, parseSircCommand } from "./sirc-commands.js";

describe("sIRC command parser", () => {
  it("preserves human message text and escapes literal commands", () => {
    expect(parseSircCommand("  hello\n世界🙂  ")).toEqual({ command: "send", body: "  hello\n世界🙂  ", kind: 0 });
    expect(parseSircCommand("//join #general")).toEqual({ command: "send", body: "/join #general", kind: 0 });
    expect(parseSircCommand('/MSG "Alice Exact" :don\'t change  my text')).toEqual({ command: "send", destination: "Alice Exact", body: "don't change  my text", kind: 0 });
    expect(parseSircCommand("/notice #TEAM heads up")).toEqual({ command: "send", destination: "#team", body: "heads up", kind: 1 });
    expect(parseSircCommand("/me opens the door")).toEqual({ command: "send", body: "opens the door", kind: 2 });
  });

  it("distinguishes join, explicit creation, read topic, and clear topic", () => {
    expect(parseSircCommand("/join #Team")).toEqual({ command: "join", name: "#team", create: false, private: false });
    expect(parseSircCommand("/create #Team private")).toEqual({ command: "join", name: "#team", create: true, private: true });
    expect(parseSircCommand("/topic #team")).toEqual({ command: "topic", channel: "#team" });
    expect(parseSircCommand("/topic #team :")).toEqual({ command: "topic", channel: "#team", topic: "" });
    expect(parseSircCommand("/topic changed topic")).toEqual({ command: "topic", topic: "changed topic" });
    expect(parseSircCommand("/part #TEAM :finished here")).toEqual({ command: "part", channel: "#team", reason: "finished here" });
  });

  it("preserves explicit false and zero mode updates", () => {
    expect(parseSircCommand("/mode #team +imptl 25")).toEqual({ command: "mode", channel: "#team", changes: { inviteOnly: true, moderated: true, private: true, topicRestricted: true, memberLimit: 25 } });
    expect(parseSircCommand("/mode -imstl")).toEqual({ command: "mode", changes: { inviteOnly: false, moderated: false, private: false, topicRestricted: false, memberLimit: 0 } });
    expect(parseSircCommand("/mode #team")).toEqual({ command: "mode", channel: "#team" });
    expect(parseSircCommand("/mode +b")).toEqual({ command: "bans" });
  });

  it.each([
    ["/invite Alice #team", { action: "invite", channel: "#team", operatorName: "Alice", reason: "" }],
    ["/kick #team Bob :reason here", { action: "kick", channel: "#team", operatorName: "Bob", reason: "reason here" }],
    ["/ban Bob reason", { action: "ban", operatorName: "Bob", reason: "reason" }],
    ["/unban #team Bob", { action: "unban", channel: "#team", operatorName: "Bob", reason: "" }],
    ['/op "Alice Exact" #team', { action: "role", channel: "#team", operatorName: "Alice Exact", role: 2, reason: "" }],
    ["/devoice Bob", { action: "role", operatorName: "Bob", role: 0, reason: "" }],
    ["/mode #team +v Bob", { action: "role", channel: "#team", operatorName: "Bob", role: 1, reason: "" }],
    ["/mode +q Bob", { action: "role", operatorName: "Bob", role: 3, reason: "" }],
    ["/mode -b Bob", { action: "unban", operatorName: "Bob", reason: "" }],
  ])("maps supported member command %s to one bounded action", (input, expected) => {
    expect(parseSircCommand(input as string)).toEqual({ command: "member", ...expected as object });
  });

  it("parses presence, literal searches, and local window commands", () => {
    expect(parseSircCommand("/away")).toEqual({ command: "away", message: "" });
    expect(parseSircCommand("/away lunch break")).toEqual({ command: "away", message: "lunch break" });
    expect(parseSircCommand('/whois "Alice Exact"')).toEqual({ command: "whois", operatorName: "Alice Exact" });
    expect(parseSircCommand("/search error: timeout")).toEqual({ command: "search", query: "error: timeout", global: true });
    expect(parseSircCommand("/lastlog exact text")).toEqual({ command: "search", query: "exact text", global: false });
    for (const command of ["help", "clear", "close", "refresh", "list", "who", "quit"]) expect(parseSircCommand(`/${command}`)).toEqual({ command });
    expect(SIRCCOMMAND_HELP.join(" ")).toContain("keep server connected");
  });

  it.each([
    "", " ", "/", "/unknown", "/join", "/join #bad.name", "/join #team private", "/create #team public", "/query",
    '/msg "Alice message', "/msg Alice", "/who extra", "/whois Alice extra", "/topic line\nline", "/invite Alice #team extra",
    "/mode +x", "/mode +ov Alice Bob", "/mode +imv Alice", "/mode -q Alice", "/mode +l", "/mode +l 0", "/mode +l 1001",
    "/mode +l 1.5", "/mode -l 20", "/unban Alice extra", "/names Alice", "/search", "/me " + "🙂".repeat(1025),
    "/away " + "🙂".repeat(129), "bad\0text", "\ud800",
  ])("rejects malformed or unsupported command %j before dispatch", input => {
    expect(() => parseSircCommand(input)).toThrow();
  });
});
