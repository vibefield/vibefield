import FieldProduct
import Foundation

// SP-7b's 7b-2b (`SP-7b-plan.md` D3 (A)) — one timeline row, PROJECTED on the phone: rosetta's
// `TimelineEntry` into the door's `IndexTimelineRow`, the Swift port of fieldd's
// `src/index-timeline.ts`. A row the direct plane hands over reads the same as the row the door
// would have sent, and `HistoryProjectionTests` holds that against fieldd's own golden pairs.
//
// Deliberately over `FieldProduct.JSONValue` with no rosetta type in sight: the port is testable on
// the fixture's bytes alone, and the reader converts rosetta's JSON at its one seam.
//
// Two gates, as in TypeScript. The ENTRY's (the contracts' `IndexTimelineEntryRow`) refuses a row
// and is strict about identity; a body's members are read by type and never refuse anything, so a
// shape this build never heard of is a row of its kind with no words. Each reader below keeps zod's
// distinction: `.optional()` refuses a JSON null where `.nullish()` admits it.
//
// What never crosses into the row, as at the door: an asset's bytes, its address on rosettad
// (`AssetRef.url` is not read into it — EL2, EL7), a citation's source, a tool's diagnostics beyond
// its summary, provenance.
//
// *Corrected 2026-11-12 (item 362f):* "reads the same as the row the door would have sent" is the ROW's law, and
// it stands. The row is no longer all the phone keeps of an entry it read directly: `detail(entry:beside:)` keeps,
// beside the row and never in it, the body's whole words when the row's were cut at `textChars` and the entry
// holds them inline (`HistoryLineDetail`). What never crosses is unchanged: for its whole words a detail reads no
// asset, no address, no citation's source, no diagnostic and no provenance.
//
// *Added 2026-11-12 (item 362f, the tool lines):* the detail also keeps what a tool line opens to
// (`HistoryToolDetail`, made by `toolDetail(entry:beside:)` at the foot of this file): a command's folder and its
// preview, a change's first diff lines, a read's and a search's paths. The sentence above still holds: no
// diagnostic is read (item 371), and a failed line opens to the summary its row already carries.
//
// *Corrected 2026-11-13 (item 362g):* this header said `AssetRef.url` "is not read", and 362f's correction that "a
// detail reads no asset, no address". Both were true until now, and both are scoped above to what they still hold
// for: the row, and a detail's whole words. EL7's sentence was the door's, where fieldd would be handing on an
// address on rosettad's own listener. On the direct read rosettad hands the phone the whole entry itself, address
// included, under the phone's own grant. So `pictures(entry:)`, at the foot of this file, now keeps beside the row,
// and never in it, the stored member an image attachment names: its address on rosettad, its digest, its type and
// its size (`HistoryPicture`). The row is unchanged and carries neither, as at the door. No byte of an asset is
// read here (EL2).
public enum HistoryProjection {
  /// `INDEX_TIMELINE.TEXT_CHARS`, held by `pnpm check:ios-fixtures`: a row's words, UTF-16 units.
  public static let textChars = 2_000
  /// `INDEX_TIMELINE.OBJECT_CHARS`, held the same way: a tool line's object and failure.
  public static let objectChars = 200
  /// Item 362f — the most a whole text may be, UTF-16 units. rosetta holds a text of up to 32 KiB inline and files
  /// a longer one as a member (a preview and its size), so an inline text within this is the whole. Past it the
  /// row's own cut stands, with its mark.
  public static let wholeChars = 32_768

  private typealias Fields = [String: JSONValue]

  /// A body's words, with the whole's size when only a preview travelled.
  private struct Words {
    let text: String
    var byteLen: JSONValue? = nil
  }

  /// A tool line's one object and its result in a few words.
  private struct Facts {
    var object: String? = nil
    var result: String? = nil
  }

  /// rosetta's `ToolStatus` values that did not complete the tool's work.
  private static let failedStatuses: Set<String> = [
    "failed", "denied", "timed_out", "cancelled", "interrupted",
  ]

  /// The six token buckets, on rosetta's wire and on the row.
  private static let usageBuckets: [(wire: String, row: String)] = [
    (wire: "input", row: "input"),
    (wire: "output", row: "output"),
    (wire: "cache_read", row: "cacheRead"),
    (wire: "cache_write", row: "cacheWrite"),
    (wire: "cache_write_1h", row: "cacheWrite1h"),
    (wire: "thinking", row: "thinking"),
  ]

  // MARK: - The row

  /// The row the reader fills; nil for an entry the gate refuses.
  static func row(entry: JSONValue) -> IndexTimelineRow? {
    guard let json = rowJSON(entry: entry) else { return nil }
    return try? IndexTimelineRow(json: json)
  }

  /// The row as the door would send it; nil for an entry the gate refuses.
  static func rowJSON(entry: JSONValue) -> JSONValue? { rowJSON(entry: entry, textBound: textChars) }

  /// The row with its words cut at `textBound` units: the door's `textChars`, or `wholeChars` for a detail's whole.
  private static func rowJSON(entry: JSONValue, textBound: Int) -> JSONValue? {
    guard let fields = entry.objectValue, admitsEntry(fields) else { return nil }
    guard let body = fields["body"]?.objectValue, let kind = body["type"]?.stringValue else {
      return nil
    }

    var row: Fields = [:]
    row["timelineId"] = fields["timeline_id"]
    row["sessionId"] = fields["session_id"]
    row["ordinal"] = fields["ordinal"]
    row["kind"] = .string(kind)
    row["at"] = num(fields["at"])
    row["model"] = str(fields["model"]).map(JSONValue.string)
    row["effort"] = str(fields["effort"]).map(JSONValue.string)
    if let group = fields["group"]?.objectValue {
      var projected: Fields = [:]
      projected["id"] = group["id"]
      projected["kind"] = group["kind"]
      row["group"] = .object(projected)
    }
    if let response = fields["response"]?.objectValue { row["responseId"] = response["id"] }

    if let words = bodyText(body) {
      let clipped = clip(words.text, textBound)
      row["text"] = .string(clipped.text)
      if clipped.clipped { row["textClipped"] = .bool(true) }
      row["textByteLen"] = words.byteLen
    }
    if let attachments = bodyAttachments(body) { row["attachments"] = .array(attachments) }
    if kind == "tool_use" { row["tool"] = projectTool(body["tool"]) }
    if kind == "notice", let notice = body["notice"]?.objectValue {
      row["notice"] = str(notice["type"]).map(JSONValue.string)
    }
    if kind == "summary" { row["summaryPurpose"] = str(body["purpose"]).map(JSONValue.string) }
    row["usage"] = projectUsage(fields["usage"])
    if let cost = fields["cost"]?.objectValue {
      switch cost["status"]?.stringValue {
      case "priced": row["costMicroUsd"] = num(cost["micro_usd"])
      case "unpriced": row["unpricedReason"] = str(cost["reason"]).map(JSONValue.string)
      default: break
      }
    }
    return .object(row)
  }

  // MARK: - Beyond the row (item 362f)

  /// What the entry carries beyond `row`, its own projection; nil when it carries nothing more: its whole words
  /// (`wholeRow`), what its tool line opens to (`toolDetail`), and the recorded pictures its attachments name
  /// (`pictures`). The last two are at the foot of this file.
  static func detail(entry: JSONValue, beside row: IndexTimelineRow) -> HistoryLineDetail? {
    let whole = wholeRow(entry: entry, beside: row)
    let tool = toolDetail(entry: entry, beside: row)
    let pictured = pictures(entry: entry)
    guard whole != nil || tool != nil || !pictured.isEmpty else { return nil }
    return HistoryLineDetail(row: row, whole: whole, tool: tool, pictures: pictured)
  }

  /// The row with the body's whole words: only where the row's were cut, and only when the entry holds them. A
  /// member text's whole is a file on the desktop (the row says its size, `textByteLen`), and an inline text past
  /// `wholeChars` is still cut at that bound: neither has a whole here.
  private static func wholeRow(entry: JSONValue, beside row: IndexTimelineRow) -> IndexTimelineRow? {
    guard row.textClipped, row.textByteLen == nil,
      let json = rowJSON(entry: entry, textBound: wholeChars), let whole = try? IndexTimelineRow(json: json),
      !whole.textClipped
    else { return nil }
    return whole
  }

  /// The entry projected: its row, and what it carries beyond it. Nil for an entry the gate refuses.
  static func projected(entry: JSONValue) -> HistoryProjected? {
    guard let row = row(entry: entry) else { return nil }
    return HistoryProjected(row: row, detail: detail(entry: entry, beside: row))
  }

  // MARK: - The readers' primitives

  private static func str(_ value: JSONValue?) -> String? {
    guard let text = value?.stringValue, !text.isEmpty else { return nil }
    return text
  }

  /// A finite number, kept in the shape it was sent.
  private static func num(_ value: JSONValue?) -> JSONValue? {
    guard let value else { return nil }
    switch value {
    case .int: return value
    case .double(let number): return number.isFinite ? value : nil
    default: return nil
    }
  }

  private static func isString(_ value: JSONValue) -> Bool { value.stringValue != nil }

  private static func isNumber(_ value: JSONValue) -> Bool { num(value) != nil }

  private static func isNonEmptyString(_ value: JSONValue?) -> Bool { str(value) != nil }

  /// zod's `.nullish()`: absent, null, or admitted.
  private static func nullish(_ value: JSONValue?, _ admits: (JSONValue) -> Bool) -> Bool {
    guard let value, !value.isNull else { return true }
    return admits(value)
  }

  /// zod's `.optional()`: absent or admitted, so a JSON null refuses.
  private static func absentOr(_ value: JSONValue?, _ admits: (JSONValue) -> Bool) -> Bool {
    guard let value else { return true }
    return admits(value)
  }

  /// A whole number as an integer, as JavaScript would print it.
  private static func number(_ value: Double) -> JSONValue {
    let whole = value.rounded() == value && value.magnitude < 9.007_199_254_740_992e15
    return whole ? .int(Int64(value)) : .double(value)
  }

  /// A number as a template literal prints it: `2.0` is `2`.
  private static func numberText(_ value: JSONValue) -> String {
    if case .int(let whole) = value { return String(whole) }
    guard let decimal = value.doubleValue else { return "" }
    if case .int(let whole) = number(decimal) { return String(whole) }
    return String(decimal)
  }

  private static func count(_ value: JSONValue?, _ one: String, _ many: String) -> String? {
    guard let value else { return nil }
    let word = value.doubleValue == 1 ? one : many
    return "\(numberText(value)) \(word)"
  }

  /// A text cut at `max` UTF-16 units, never through a surrogate pair.
  static func clip(_ text: String, _ max: Int) -> (text: String, clipped: Bool) {
    guard text.utf16.count > max else { return (text, false) }
    var units = Array(text.utf16.prefix(max))
    if let last = units.last, UTF16.isLeadSurrogate(last) { units.removeLast() }
    return (String(decoding: units, as: UTF16.self), true)
  }

  /// The first line, trimmed as JavaScript trims: read by scalar, because a `Character` search
  /// misses the newline inside a CRLF grapheme.
  static func firstLine(_ text: String) -> String {
    let scalars = Array(text.unicodeScalars)
    var last = scalars.firstIndex { $0.value == 10 } ?? scalars.count
    var first = 0
    while first < last, isTrimmed(scalars[first]) { first += 1 }
    while last > first, isTrimmed(scalars[last - 1]) { last -= 1 }
    var kept = String.UnicodeScalarView()
    kept.append(contentsOf: scalars[first..<last])
    return String(kept)
  }

  /// ECMAScript's WhiteSpace and LineTerminator: NEL (U+0085) is deliberately not one.
  private static func isTrimmed(_ scalar: Unicode.Scalar) -> Bool {
    switch scalar.value {
    case 0x09...0x0D, 0x20, 0xA0, 0x1680, 0x2000...0x200A: return true
    case 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF: return true
    default: return false
    }
  }

  // MARK: - The entry's gate (the contracts' `IndexTimelineEntryRow`)

  private static func admitsEntry(_ entry: Fields) -> Bool {
    guard isNonEmptyString(entry["timeline_id"]), isNonEmptyString(entry["session_id"]) else {
      return false
    }
    guard num(entry["ordinal"]) != nil else { return false }
    guard let group = entry["group"]?.objectValue else { return false }
    guard group["id"]?.stringValue != nil, group["kind"]?.stringValue != nil else { return false }
    guard entry["body"]?["type"]?.stringValue != nil else { return false }
    guard nullish(entry["response"], admitsResponse) else { return false }
    guard nullish(entry["at"], isNumber) else { return false }
    guard nullish(entry["model"], isString), nullish(entry["effort"], isString) else {
      return false
    }
    guard nullish(entry["usage"], admitsUsage) else { return false }
    return nullish(entry["cost"], admitsCost)
  }

  private static func admitsResponse(_ value: JSONValue) -> Bool {
    value["id"]?.stringValue != nil
  }

  private static func admitsUsage(_ value: JSONValue) -> Bool {
    guard let usage = value.objectValue else { return false }
    return usageBuckets.allSatisfy { nullish(usage[$0.wire], isNumber) }
  }

  private static func admitsCost(_ value: JSONValue) -> Bool {
    guard let cost = value.objectValue, cost["status"]?.stringValue != nil else { return false }
    return absentOr(cost["micro_usd"], isNumber) && absentOr(cost["reason"], isString)
  }

  // MARK: - Words

  /// rosetta's `CanonicalText` as words: an `inline` text, or a `member`'s preview with the whole's
  /// size. A third form, or a member of the wrong type, is no text.
  private static func textOf(_ value: JSONValue?) -> Words? {
    guard let row = value?.objectValue, let type = row["type"]?.stringValue else { return nil }
    let text = row["text"]
    let preview = row["preview"]
    let byteLen = row["byte_len"]
    guard absentOr(text, isString), absentOr(preview, isString) else { return nil }
    guard absentOr(byteLen, isNumber) else { return nil }
    switch type {
    case "inline":
      return text?.stringValue.map { Words(text: $0) }
    case "member":
      return preview?.stringValue.map { Words(text: $0, byteLen: byteLen) }
    default:
      return nil
    }
  }

  /// A body's words by its kind. Nil when the kind carries none, as a tool row does.
  private static func bodyText(_ body: Fields) -> Words? {
    switch body["type"]?.stringValue ?? "" {
    case "user", "agent", "thinking", "summary":
      return textOf(body["text"])
    case "notice":
      guard let notice = body["notice"]?.objectValue else { return nil }
      return noticeText(notice)
    case "collaboration":
      guard let event = body["event"]?.objectValue else { return nil }
      if let summary = str(event["summary"]) { return Words(text: summary) }
      return textOf(event["body"])
    default:
      return nil
    }
  }

  private static func noticeText(_ notice: Fields) -> Words? {
    switch notice["type"]?.stringValue ?? "" {
    case "command_output":
      return textOf(notice["output"])
    case "runtime_error", "async_task":
      return str(notice["summary"]).map { Words(text: $0) }
    case "compaction":
      return str(notice["reason"]).map { Words(text: $0) }
    // HR-V7 (2026-11-27, S6 item 1) — rosetta's `turn_ended` notice, as fieldd reads it (`index-timeline.ts`): a
    // `failed` end says its `reason`, where a failed turn's error lives once the adapter projects it with no reply
    // row. A `stopped` or `finished` end, an outcome this build does not know, and a reason that is null, absent,
    // empty or not a string say nothing. The row's `notice` stays `turn_ended` whatever the outcome.
    case "turn_ended":
      guard notice["outcome"]?.stringValue == "failed" else { return nil }
      return str(notice["reason"]).map { Words(text: $0) }
    default:
      return nil
    }
  }

  private static func bodyAttachments(_ body: Fields) -> [JSONValue]? {
    switch body["type"]?.stringValue ?? "" {
    case "user", "agent":
      return projectAttachments(body["attachments"])
    case "collaboration":
      return projectAttachments(body["event"]?["attachments"])
    default:
      return nil
    }
  }

  // MARK: - Attachments, as refs

  private static func admitsAttachment(_ value: JSONValue) -> Bool {
    guard let row = value.objectValue else { return false }
    guard isNonEmptyString(row["id"]), row["kind"]?.stringValue != nil else { return false }
    guard nullish(row["label"], isString), nullish(row["name"], isString) else { return false }
    guard nullish(row["media_type"], isString) else { return false }
    guard nullish(row["byte_len"], isNumber) else { return false }
    guard let source = row["source"]?.objectValue else { return false }
    guard source["type"]?.stringValue != nil else { return false }
    return absentOr(source["reason"], isString)
  }

  /// One attachment as a ref; nil for one the gate refuses, which the caller drops.
  private static func projectAttachment(_ value: JSONValue) -> JSONValue? {
    guard admitsAttachment(value), let row = value.objectValue else { return nil }
    let source = row["source"]?.objectValue
    let unavailable = source?["type"]?.stringValue == "unavailable"
    let name = str(row["name"]) ?? str(row["label"])
    var ref: Fields = [:]
    ref["id"] = row["id"]
    ref["kind"] = row["kind"]
    ref["name"] = name.map(JSONValue.string)
    ref["mediaType"] = str(row["media_type"]).map(JSONValue.string)
    ref["byteLen"] = num(row["byte_len"])
    ref["available"] = .bool(!unavailable)
    if unavailable { ref["reason"] = str(source?["reason"]).map(JSONValue.string) }
    return .object(ref)
  }

  /// Nil when the member is not an array or leaves no ref.
  private static func projectAttachments(_ value: JSONValue?) -> [JSONValue]? {
    guard let items = value?.arrayValue else { return nil }
    let refs = items.compactMap(projectAttachment)
    return refs.isEmpty ? nil : refs
  }

  // MARK: - A tool's line

  private static func admitsTool(_ tool: Fields) -> Bool {
    guard tool["native"]?["name"]?.stringValue != nil else { return false }
    guard tool["status"]?["value"]?.stringValue != nil else { return false }
    guard tool["action"]?["type"]?.stringValue != nil else { return false }
    guard nullish(tool["failure"], admitsFailure) else { return false }
    guard nullish(tool["timing"], admitsTiming) else { return false }
    return absentOr(tool["attachments"], admitsAttachments)
  }

  private static func admitsFailure(_ value: JSONValue) -> Bool {
    guard let failure = value.objectValue, failure["kind"]?.stringValue != nil else { return false }
    return nullish(failure["summary"], isString)
  }

  private static func admitsTiming(_ value: JSONValue) -> Bool {
    guard let timing = value.objectValue else { return false }
    guard nullish(timing["started_at"], isNumber) else { return false }
    guard nullish(timing["completed_at"], isNumber) else { return false }
    return nullish(timing["duration_ms"], isNumber)
  }

  /// A tool's array is strict where a body's is tolerant: one unreadable item refuses the line.
  private static func admitsAttachments(_ value: JSONValue) -> Bool {
    guard let items = value.arrayValue else { return false }
    return items.allSatisfy(admitsAttachment)
  }

  /// A tool interaction's facts; nil when the gate refuses it, and the row stays a `tool_use` row
  /// with no line to draw.
  private static func projectTool(_ value: JSONValue?) -> JSONValue? {
    guard let tool = value?.objectValue, admitsTool(tool) else { return nil }
    guard let action = tool["action"]?.objectValue else { return nil }
    let status = tool["status"]?["value"]?.stringValue ?? ""
    let failure = tool["failure"]?.objectValue
    let facts = actionFacts(action)

    var row: Fields = [:]
    row["name"] = tool["native"]?["name"]
    row["family"] = action["type"]
    row["status"] = .string(status)
    row["failed"] = .bool(failedStatuses.contains(status) || failure != nil)
    if let failure, let text = str(failure["summary"]) ?? str(failure["kind"]) {
      row["failure"] = .string(clip(text, objectChars).text)
    }
    if let object = facts.object {
      let clipped = clip(object, objectChars)
      row["object"] = .string(clipped.text)
      if clipped.clipped { row["objectClipped"] = .bool(true) }
    }
    row["result"] = facts.result.map(JSONValue.string)
    row["durationMs"] = durationMs(tool["timing"])
    if let refs = projectAttachments(tool["attachments"]) { row["attachments"] = .array(refs) }
    return .object(row)
  }

  /// The stated duration, or the span between two stamps that run forward.
  private static func durationMs(_ value: JSONValue?) -> JSONValue? {
    guard let timing = value?.objectValue else { return nil }
    if let stated = num(timing["duration_ms"]) { return stated }
    guard let started = num(timing["started_at"])?.doubleValue else { return nil }
    guard let completed = num(timing["completed_at"])?.doubleValue else { return nil }
    return completed >= started ? number(completed - started) : nil
  }

  /// rosetta's `ResourceRef` as a label: the path, the URL, the id.
  private static func resourceLabel(_ value: JSONValue?) -> String? {
    guard let ref = value?.objectValue else { return nil }
    switch ref["type"]?.stringValue ?? "" {
    case "file", "directory": return str(ref["path"])
    case "url": return str(ref["url"])
    case "session", "task", "process": return str(ref["id"])
    case "asset": return str(ref["asset"]?["media_type"]) ?? "asset"
    default: return nil
    }
  }

  /// The object and the result by the action's family. An unknown family carries neither.
  private static func actionFacts(_ action: Fields) -> Facts {
    let family = action["type"]?.stringValue ?? ""
    let outcome = action["outcome"]?.objectValue
    switch family {
    case "shell", "code_execute":
      return runFacts(action[family == "shell" ? "command" : "code"], outcome)
    case "file_read":
      return fileReadFacts(action)
    case "file_list":
      let result = count(num(outcome?["entry_count"]), "entry", "entries")
      return Facts(object: resourceLabel(action["directory"]), result: result)
    case "file_search", "code_lookup", "web_search", "tool_discovery":
      return Facts(object: str(action["query"]), result: searchTotal(family, action, outcome))
    case "file_change":
      return fileChangeFacts(action)
    case "web_fetch", "web_navigate":
      let object = resourceLabel(action["url"]) ?? str(action["pattern"])
      return Facts(object: object, result: num(outcome?["http_status"]).map(numberText))
    case "external":
      return externalFacts(action)
    case "process":
      return Facts(object: str(action["process_id"]), result: str(outcome?["state"]))
    case "finding":
      return Facts(result: count(num(action["total_count"]), "finding", "findings"))
    case "orchestration":
      return Facts(result: count(num(action["executed_child_count"]), "child", "children"))
    default:
      return namedFacts(family, action)
    }
  }

  /// The families whose object is a name or a sentence.
  private static func namedFacts(_ family: String, _ action: Fields) -> Facts {
    switch family {
    case "delegate", "workflow", "schedule":
      let object = str(action["name"]) ?? textOf(action["objective"])?.text ?? str(action["reason"])
      return Facts(object: object.map(firstLine))
    case "task":
      let object = str(action["subject"]) ?? textOf(action["description"])?.text
      return Facts(object: object.map(firstLine), result: str(action["status"]))
    case "plan", "artifact", "skill":
      return Facts(object: str(action["title"]) ?? str(action["name"]))
    case "question":
      let prompt = textOf(action["questions"]?.arrayValue?.first?["prompt"])?.text
      return Facts(object: prompt.map(firstLine))
    case "notification":
      let summary = textOf(action["summary"])?.text
      return Facts(object: summary.map(firstLine))
    case "mode":
      return Facts(object: str(action["mode"]))
    default:
      return Facts()
    }
  }

  private static func runFacts(_ source: JSONValue?, _ outcome: Fields?) -> Facts {
    var facts = Facts()
    if let words = textOf(source) { facts.object = firstLine(words.text) }
    if let exit = num(outcome?["exit_code"]) {
      facts.result = "exit \(numberText(exit))"
    } else {
      facts.result = str(outcome?["signal"])
    }
    return facts
  }

  private static func fileReadFacts(_ action: Fields) -> Facts {
    let targets = action["targets"]?.arrayValue ?? []
    var facts = Facts()
    facts.object = resourceLabel(targets.first?["resource"])
    if targets.count > 1 { facts.result = "\(targets.count) files" }
    return facts
  }

  private static func searchTotal(
    _ family: String, _ action: Fields, _ outcome: Fields?
  ) -> String? {
    switch family {
    case "file_search": return count(num(outcome?["match_count"]), "match", "matches")
    case "code_lookup": return count(num(outcome?["total_count"]), "location", "locations")
    case "web_search": return count(num(outcome?["total_count"]), "source", "sources")
    default: return count(num(action["total_count"]), "tool", "tools")
    }
  }

  private static func fileChangeFacts(_ action: Fields) -> Facts {
    let changes = action["changes"]?.arrayValue ?? []
    var facts = Facts()
    facts.object = resourceLabel(changes.first?["path"])
    if changes.count > 1 {
      facts.result = "\(changes.count) files"
      return facts
    }
    var added = 0.0
    var removed = 0.0
    var counted = false
    for change in changes {
      let lineAdds = num(change["lines_added"])?.doubleValue
      let lineCuts = num(change["lines_removed"])?.doubleValue
      if lineAdds != nil || lineCuts != nil { counted = true }
      added += lineAdds ?? 0
      removed += lineCuts ?? 0
    }
    guard counted else { return facts }
    var parts: [String] = []
    if added > 0 { parts.append("+\(numberText(number(added)))") }
    if removed > 0 { parts.append("\u{2212}\(numberText(number(removed)))") }
    if !parts.isEmpty { facts.result = parts.joined(separator: " ") }
    return facts
  }

  private static func externalFacts(_ action: Fields) -> Facts {
    guard let operation = str(action["operation"]) else { return Facts() }
    guard let subject = str(action["subject"]) else { return Facts(object: operation) }
    return Facts(object: "\(operation) \(subject)")
  }

  private static func projectUsage(_ value: JSONValue?) -> JSONValue? {
    guard let usage = value?.objectValue else { return nil }
    var row: Fields = [:]
    for bucket in usageBuckets { row[bucket.row] = num(usage[bucket.wire]) }
    return row.isEmpty ? nil : JSONValue.object(row)
  }
}

// MARK: - What a tool line opens to (item 362f)

extension HistoryProjection {
  /// What the entry's tool line opens to; nil when it would say nothing its line does not. `row` is the entry's
  /// own projection: the family and the failure are read from it, so the detail and the line agree.
  ///
  /// - A command or code: its folder, and its source as the room previews it.
  /// - A change: its first files, each with the first lines of its diff.
  /// - A read: the files it named with their ranges, when it named a range or more than one file (one file with
  ///   no range is what the line already says).
  /// - A search: the paths it found.
  /// - A line that failed: its summary under any of those, and alone when it says more than the line shows (more
  ///   than one line, or past the 60 the line cuts it at). A failure that is a kind is the line's to say.
  static func toolDetail(entry: JSONValue, beside row: IndexTimelineRow) -> HistoryToolDetail? {
    guard let line = row.tool, let action = entry["body"]?["tool"]?["action"]?.objectValue else { return nil }
    var detail = HistoryToolDetail()
    switch line.family {
    case "shell", "code_execute":
      let source = textOf(action[line.family == "shell" ? "command" : "code"])?.text
      let truncated = action["source_truncated"]?.boolValue == true
      detail.command = source.flatMap { commandPreview($0, sourceTruncated: truncated) }
      detail.folder = resourceLabel(action["cwd"]).map { clip($0, objectChars).text }
    case "file_change":
      let changes = action["changes"]?.arrayValue ?? []
      detail.files = changes.prefix(HistoryToolDetail.changeFiles).compactMap(changedFile)
      detail.moreFiles = max(0, changes.count - HistoryToolDetail.changeFiles)
    case "file_read":
      let targets = action["targets"]?.arrayValue ?? []
      let named = targets.prefix(HistoryToolDetail.listed).compactMap(readTarget)
      if targets.count > 1 || named.contains(where: { $0.range != nil }) {
        detail.paths = named
        detail.morePaths = max(0, targets.count - HistoryToolDetail.listed)
      }
    case "file_search":
      let outcome = action["outcome"]?.objectValue
      let found = outcome?["paths"]?.arrayValue ?? []
      detail.paths = found.prefix(HistoryToolDetail.listed).compactMap { resource in
        resourceLabel(resource).map { HistoryToolDetail.Path(path: clip($0, objectChars).text, range: nil) }
      }
      if !detail.paths.isEmpty {
        // the room's `total > shown.length`: the index's own total, or what it listed
        let stated = num(outcome?["total_paths"])?.doubleValue.flatMap { Int(exactly: $0.rounded()) }
        let total = stated ?? found.count
        detail.morePaths = max(0, total - min(found.count, HistoryToolDetail.listed))
      }
    default:
      break
    }
    if line.failed, let failure = line.failure, !FieldHistoryModel.isBareWord(failure) {
      let whole = failure.trimmingCharacters(in: .whitespacesAndNewlines)
      let saysMore = FieldHistoryModel.firstLine(whole, max: 60) != whole
      if !whole.isEmpty, !detail.isEmpty || saysMore { detail.failure = whole }
    }
    return detail.isEmpty ? nil : detail
  }

  private static func changedFile(_ change: JSONValue) -> HistoryToolDetail.File? {
    guard let path = resourceLabel(change["path"]) else { return nil }
    let diff = diffLines(textOf(change["diff"])?.text ?? "")
    return HistoryToolDetail.File(path: clip(path, objectChars).text, lines: diff.lines, more: diff.more)
  }

  private static func readTarget(_ target: JSONValue) -> HistoryToolDetail.Path? {
    guard let path = resourceLabel(target["resource"]) else { return nil }
    return HistoryToolDetail.Path(path: clip(path, objectChars).text, range: rangeText(target["range"]))
  }

  /// `L1–180` · `p3–4` · `L5`: the room's `rangeText` (lib/transcript/families.ts). A range of one, or with no
  /// count, is its start.
  static func rangeText(_ value: JSONValue?) -> String? {
    guard let range = value?.objectValue, let start = num(range["start"])?.doubleValue else { return nil }
    let mark = range["unit"]?.stringValue == "line" ? "L" : "p"
    let first = "\(mark)\(numberText(number(start)))"
    guard let count = num(range["count"])?.doubleValue else { return first }
    let end = start + count - 1
    return end <= start ? first : "\(first)\u{2013}\(numberText(number(end)))"
  }

  /// A command as the room previews it (`commandPreviewText`, lib/transcript/families.ts): its first line that is
  /// not blank, whole; or its first 39 code points and `...` when the source was truncated, has more than one
  /// line, or is longer than 42. Nil for a command of nothing but space.
  ///
  /// A long command reaches the phone already cut to this by rosetta, with `source_truncated` set; its whole is
  /// one read away on the desktop (`show full command`), a route the phone's client does not have.
  static func commandPreview(_ text: String, sourceTruncated: Bool) -> String? {
    let lines = split(text, returns: true)
    let line = lines.first { !firstLine($0).isEmpty } ?? ""
    let points = Array(line.unicodeScalars)
    guard !points.isEmpty else { return nil }
    guard sourceTruncated || lines.count > 1 || points.count > HistoryToolDetail.commandChars else { return line }
    var kept = String.UnicodeScalarView()
    kept.append(contentsOf: points.prefix(HistoryToolDetail.commandChars - 3))
    return String(kept) + "..."
  }

  /// The first lines of a diff as the room draws them (`DiffLines` in components/transcript/detail-parts.tsx, over
  /// `parseDiff` in components/file-viewer/diff/parse.ts), and how many more there are.
  ///
  /// The lines are those of its hunks; headers and the preamble are neither drawn nor counted. A hunk opens at
  /// `@@ -a,b +c,d @@`, or at a bare `@@` (Codex's patches, which give no place, so their lines have no number).
  /// Inside one, `+` adds, `-` takes out, a space or an empty line is context, a backslash line is a note (drawn
  /// as context, with no number), and anything else ends the hunk. A line's number is its place in the new file,
  /// or in the old one for a line taken out. Text in which no hunk is read is drawn as it stands, its first lines
  /// as context. A blank diff has no lines.
  ///
  /// The phone's own bound: a line is cut at `objectChars`, where the room lets it run on and scrolls sideways.
  static func diffLines(_ text: String) -> (lines: [HistoryToolDetail.DiffLine], more: Int) {
    guard !text.unicodeScalars.allSatisfy(isTrimmed) else { return ([], 0) }
    let cap = HistoryToolDetail.diffLines
    let raw = split(text, returns: false)
    var lines: [HistoryToolDetail.DiffLine] = []
    var total = 0
    var inHunk = false
    var old: Int? = nil
    var new: Int? = nil
    for line in raw {
      if let start = hunkStart(line) {
        inHunk = true
        old = start.old
        new = start.new
        continue
      }
      if isBareHunk(line) {
        inHunk = true
        old = nil
        new = nil
        continue
      }
      guard inHunk else { continue }
      let points = line.unicodeScalars
      var rest = String.UnicodeScalarView()
      rest.append(contentsOf: points.dropFirst())
      var words = String(rest)
      let kind: HistoryToolDetail.DiffLine.Kind
      let number: Int?
      switch points.first ?? " " {
      case "+":
        kind = .add
        number = new
        new = new.map { $0 + 1 }
      case "-":
        kind = .del
        number = old
        old = old.map { $0 + 1 }
      case " ":
        kind = .context
        number = new ?? old
        old = old.map { $0 + 1 }
        new = new.map { $0 + 1 }
      case "\\":
        kind = .context
        number = nil
        words = firstLine(words)
      default:
        inHunk = false
        continue
      }
      total += 1
      if lines.count < cap {
        lines.append(HistoryToolDetail.DiffLine(kind: kind, number: number, text: clip(words, objectChars).text))
      }
    }
    if total == 0 {
      total = raw.count
      lines = raw.prefix(cap).map {
        HistoryToolDetail.DiffLine(kind: .context, number: nil, text: clip($0, objectChars).text)
      }
    }
    return (lines, max(0, total - cap))
  }

  /// The room's `HUNK`: `^@@+ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@+(.*)$`. The two starts, or nil when the line
  /// is no such header. A start too long to be a number is no place.
  private static func hunkStart(_ line: String) -> (old: Int?, new: Int?)? {
    let bytes = Array(line.utf8)
    var at = 0
    func run(_ byte: UInt8) -> Int {
      let from = at
      while at < bytes.count, bytes[at] == byte { at += 1 }
      return at - from
    }
    func take(_ text: String) -> Bool {
      let wanted = Array(text.utf8)
      guard bytes[at...].starts(with: wanted) else { return false }
      at += wanted.count
      return true
    }
    // a run of ASCII digits: whether there was one, and its value when it fits
    func digits() -> (found: Bool, value: Int?) {
      let from = at
      while at < bytes.count, (0x30...0x39).contains(bytes[at]) { at += 1 }
      return (at > from, Int(String(decoding: bytes[from..<at], as: UTF8.self)))
    }
    // `,` then a count: the group is optional, and a comma with no digits after it is no header
    func count() -> Bool {
      guard at < bytes.count, bytes[at] == 0x2C else { return true }
      at += 1
      return digits().found
    }
    guard run(0x40) >= 2, take(" -") else { return nil }
    let old = digits()
    guard old.found, count(), take(" +") else { return nil }
    let new = digits()
    guard new.found, count(), take(" "), run(0x40) >= 2 else { return nil }
    // `(.*)$`: a dot stops at a line terminator, so one after the header is no match
    let tail = String(decoding: bytes[at...], as: UTF8.self)
    guard !tail.unicodeScalars.contains(where: isLineTerminator) else { return nil }
    return (old.value, new.value)
  }

  /// The room's `UNPOSITIONED_HUNK`: `^@@(?:\s+(.*))?$`. Two at-signs alone, or two and then space.
  private static func isBareHunk(_ line: String) -> Bool {
    let points = Array(line.unicodeScalars)
    guard points.count >= 2, points[0] == "@", points[1] == "@" else { return false }
    guard points.count > 2 else { return true }
    guard isTrimmed(points[2]) else { return false }
    var at = 2
    while at < points.count, isTrimmed(points[at]) { at += 1 }
    return !points[at...].contains(where: isLineTerminator)
  }

  /// ECMAScript's LineTerminator, which a regular expression's dot does not match.
  private static func isLineTerminator(_ scalar: Unicode.Scalar) -> Bool {
    scalar.value == 0x0A || scalar.value == 0x0D || scalar.value == 0x2028 || scalar.value == 0x2029
  }

  /// JavaScript's `text.split("\n")`, or with `returns` its `text.split(/\r?\n/)`: by scalar, because a
  /// `Character` holds a CRLF as one.
  private static func split(_ text: String, returns: Bool) -> [String] {
    var lines: [String] = []
    var current = String.UnicodeScalarView()
    for scalar in text.unicodeScalars {
      guard scalar.value == 0x0A else {
        current.append(scalar)
        continue
      }
      if returns, current.last?.value == 0x0D { current.removeLast() }
      lines.append(String(current))
      current = String.UnicodeScalarView()
    }
    lines.append(String(current))
    return lines
  }
}

// MARK: - The pictures an entry carries (item 362g)

extension HistoryProjection {
  /// rosetta's six recorded image formats, each with the one extension its stored member's name carries (the
  /// room's `RECORDED_IMAGE_EXTENSION`).
  private static let recordedImages: [(mediaType: String, ext: String)] = [
    (mediaType: "image/png", ext: "png"),
    (mediaType: "image/jpeg", ext: "jpg"),
    (mediaType: "image/gif", ext: "gif"),
    (mediaType: "image/webp", ext: "webp"),
    (mediaType: "image/bmp", ext: "bmp"),
    (mediaType: "image/x-icon", ext: "ico"),
  ]

  /// The four sized members a legacy WebP bundle holds (the room's `BUNDLE_VARIANTS`).
  private static let bundleVariants = ["rail", "tile", "tile2x", "preview"]

  /// The recorded pictures the entry's attachments name, by attachment id; empty when it names none, and for an
  /// entry the gate refuses. A picture says WHICH stored image an attachment is (its address on rosettad, its
  /// digest, its type, its size) and holds nothing of the image: no byte is read here.
  ///
  /// The attachments read are the ones the row carries, from the same members and through the same gates as the
  /// row's refs (`bodyAttachments`, `projectTool`): a prompt's and a reply's (`body.attachments`), a team
  /// message's (`body.event.attachments`) and a tool's (`body.tool.attachments`). So a picture is never kept for
  /// an attachment its row dropped. Two attachments under one id are one picture, the first.
  ///
  /// Which of them are pictures is the room's rule for what it draws as an image, ported rule for rule from
  /// rosetta at the pin 811e554c6 (clients/room/src): the attachment's kind is `image` (`Tile`,
  /// components/transcript/Attachments.tsx), its source is a stored member (`imageResource`,
  /// components/transcript/attachment-file-source.ts), and that member is a recorded image
  /// (`isRecordedImageAsset`, lib/image-media.ts). Not ported: the images the room finds among an artifact's, a
  /// workflow's, a structured output's and an external tool's resources (`rowImages`, lib/transcript/images.ts).
  /// They are no attachment, so the row has no ref for one.
  static func pictures(entry: JSONValue) -> [String: HistoryPicture] {
    guard let fields = entry.objectValue, admitsEntry(fields), let body = fields["body"]?.objectValue else {
      return [:]
    }
    var found: [String: HistoryPicture] = [:]
    for attachment in carriedAttachments(body) {
      guard let recorded = recordedPicture(attachment), found[recorded.attachmentId] == nil else { continue }
      found[recorded.attachmentId] = recorded
    }
    return found
  }

  /// The attachments the row carries, as the entry holds them: the array `bodyAttachments` or `projectTool` reads,
  /// and of it the items the attachment gate admits. A tool's are read only when its line is: one unreadable item
  /// refuses the whole line, and its row then carries no attachment at all.
  private static func carriedAttachments(_ body: Fields) -> [JSONValue] {
    let items: [JSONValue]?
    switch body["type"]?.stringValue ?? "" {
    case "user", "agent":
      items = body["attachments"]?.arrayValue
    case "collaboration":
      items = body["event"]?["attachments"]?.arrayValue
    case "tool_use":
      guard let tool = body["tool"]?.objectValue, admitsTool(tool) else { return [] }
      items = tool["attachments"]?.arrayValue
    default:
      items = nil
    }
    return (items ?? []).filter(admitsAttachment)
  }

  /// One attachment as a picture; nil when the room would not draw it as an image.
  private static func recordedPicture(_ attachment: JSONValue) -> HistoryPicture? {
    guard let id = str(attachment["id"]), let kind = attachment["kind"]?.stringValue, same(kind, "image") else {
      return nil
    }
    guard let source = attachment["source"], let type = source["type"]?.stringValue, same(type, "asset") else {
      return nil
    }
    guard let asset = source["asset"], let image = recordedImage(asset) else { return nil }
    return HistoryPicture(attachmentId: id, base: image.base, variants: image.variants)
  }

  /// The room's `isRecordedImageAsset`: a recorded original (a member in one of the six formats, with no rendition
  /// map), or a complete legacy WebP bundle (`isLegacyImageBundle`: the member and its four renditions, WebP
  /// throughout). A member that states a rendition map is judged as a bundle, even an empty map; a null one is no
  /// map. A rendition under any other name is neither judged nor kept.
  private static func recordedImage(
    _ asset: JSONValue
  ) -> (base: HistoryPictureMember, variants: [String: HistoryPictureMember])? {
    if let renditions = asset["image_variants"], !renditions.isNull {
      guard let base = member(asset, mediaType: "image/webp", ext: "webp") else { return nil }
      var variants: [String: HistoryPictureMember] = [:]
      for name in bundleVariants {
        guard let named = renditions[name], let sized = member(named, mediaType: "image/webp", ext: "webp")
        else { return nil }
        variants[name] = sized
      }
      return (base, variants)
    }
    guard let stated = asset["media_type"]?.stringValue,
      let format = recordedImages.first(where: { same($0.mediaType, stated) }),
      let base = member(asset, mediaType: format.mediaType, ext: format.ext)
    else { return nil }
    return (base, [:])
  }

  /// The room's `isMember`: one content-addressed member. Its type is the one asked for, its size is above zero,
  /// its digest is sixty-four lowercase hex digits (`/^[a-f0-9]{64}$/`), and its address is
  /// `/api/assets/<digest>.<extension>` and nothing else: no host, no query.
  ///
  /// Where this is narrower than the TypeScript: each member must be of its JSON type, and the size a whole
  /// number. The room's `byte_len > 0` and its template string would coerce a numeric string, a fraction or a
  /// one-item array; rosetta's wire sends a string, a string, a string and a u64, so neither reads a real row
  /// differently.
  private static func member(_ value: JSONValue, mediaType: String, ext: String) -> HistoryPictureMember? {
    guard let stated = value["media_type"]?.stringValue, same(stated, mediaType) else { return nil }
    guard let size = value["byte_len"]?.intValue, size > 0, let byteLen = Int(exactly: size) else { return nil }
    guard let digest = value["digest"]?.stringValue, isDigest(digest) else { return nil }
    guard let url = value["url"]?.stringValue, same(url, "/api/assets/\(digest).\(ext)") else { return nil }
    return HistoryPictureMember(url: url, digest: digest, mediaType: stated, byteLen: byteLen)
  }

  private static func isDigest(_ text: String) -> Bool {
    let bytes = text.utf8
    return bytes.count == 64 && bytes.allSatisfy { (0x30...0x39).contains($0) || (0x61...0x66).contains($0) }
  }

  /// JavaScript's `===` on two strings: unit for unit. A Swift `==` is by canonical equivalence, so this port
  /// needs no argument about which characters normalise to which.
  private static func same(_ left: String, _ right: String) -> Bool {
    left.utf8.elementsEqual(right.utf8)
  }
}

/// D-2c (a): an entry's row is made once and made again only when the entry changed. rosetta's
/// client hands over the whole visible list on every change and a `TimelineEntry` has no revision,
/// so the cache keeps each entry beside its row and compares. A refused entry keeps its refusal.
struct HistoryProjectionCache<Entry: Equatable, Row> {
  private struct Held {
    let entry: Entry
    let row: Row?
  }

  private var held: [String: Held] = [:]

  /// How many times an entry has been projected: what the tests hold D-2c (a) by.
  private(set) var projections = 0

  init() {}

  /// The rows of `entries`, in their order. An id absent from `entries` is forgotten.
  mutating func rows(
    of entries: [Entry], id: (Entry) -> String, project: (Entry) -> Row?
  ) -> [Row] {
    var next: [String: Held] = [:]
    next.reserveCapacity(entries.count)
    var rows: [Row] = []
    rows.reserveCapacity(entries.count)
    for entry in entries {
      let key = id(entry)
      let row: Row?
      if let known = held[key], known.entry == entry {
        row = known.row
      } else {
        row = project(entry)
        projections += 1
      }
      next[key] = Held(entry: entry, row: row)
      if let row { rows.append(row) }
    }
    held = next
    return rows
  }
}
