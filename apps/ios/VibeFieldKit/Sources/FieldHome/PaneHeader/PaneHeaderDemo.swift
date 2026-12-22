#if DEBUG
  import FieldAgents
  import FieldMesh
  import FieldProduct
  import FieldWorkspace
  import Foundation

  /// `-vf-demo-pane-header=<card>[/<step>…][,<key>=<value>…]` (PF-25) — a FIXTURE for the pill and its three cards,
  /// for looking at their own pixels with no desktop. Any agent's open card is drawn as a run that has been open for 1h
  /// 05m, its door answers from what stands here, and the card named (`model`, `context`, `spend`; any other word:
  /// none) opens by itself two seconds in, and goes into what is named (`context/mcp/figma`, `spend/subagents`).
  /// `level` is the effort it stands at (`high`), `mode=on` puts the agent's setting beside it on, `name` is its
  /// project's name, `agent` the catalog's id of the agent it is drawn as, and `answer` a word it refuses every change
  /// with. It reaches no daemon and changes no agent, and it cannot run in a build that reads no launch arguments. It
  /// names no agent of its own (wall R23b).
  struct PaneHeaderDemo {
    static let argument = "-vf-demo-pane-header="
    @MainActor static let launched = PaneHeaderDemo(LaunchArguments.current)

    let card: PaneHeader.Card?
    let into: [String]
    private let words: [String: String]
    /// the agent it is drawn as, by the contracts' own copy of the catalog; nil: its own
    private let entry: AgentCatalogEntry?

    @MainActor init?(_ arguments: [String]) {
      guard let named = arguments.first(where: { $0.hasPrefix(Self.argument) }) else { return nil }
      let list = named.dropFirst(Self.argument.count).split(separator: ",")
      let opens = (list.first ?? "").split(separator: "/").map(String.init)
      card = PaneHeader.Card.allCases.first { "\($0)" == opens.first }
      into = Array(opens.dropFirst())
      var words: [String: String] = [:]
      for pair in list.dropFirst().map({ $0.split(separator: "=", maxSplits: 1) }) where pair.count == 2 {
        words[String(pair[0])] = String(pair[1])
      }
      self.words = words
      entry = words["agent"].flatMap { id in
        (try? AgentCatalogResult(json: WorkspaceFixtureDoor.fixture("agent-catalog.valid")))
          .flatMap { AgentCatalog($0).entry(for: AgentProvider(rawValue: id)) }
      }
    }

    /// A screenshot cannot touch the pill.
    @MainActor func open(_ header: PaneHeader, of bubble: FieldBubble) async {
      guard let card, (try? await Task.sleep(for: .seconds(2))) != nil else { return }
      header.press(card, of: PaneHeader.run(bubble))
      into.forEach(header.enter)
    }

    /// The card's run as the fixture draws it.
    func dressed(_ bubble: FieldBubble) -> FieldBubble {
      guard let agent = bubble.agent else { return bubble }
      let provider = entry?.id ?? agent.provider
      let model = Self.models(provider)[0]
      return FieldBubble(
        id: bubble.id, project: words["name"] ?? bubble.project, detail: bubble.detail, status: bubble.status,
        identityKey: bubble.identityKey, createdAt: bubble.createdAt,
        agent: AgentFacet(
          provider: provider, label: agent.label, modelName: model.label, contextUsedPercent: 23,
          effort: AgentEffort(value: words["level"] ?? "high"),
          cost: AgentCost(usd: Self.used.micro / 1_000_000, coverage: "complete"), tokens: Self.used.tokens,
          running: AgentRunning(before: 0, total: Double(Self.length) / 1000), join: agent.join,
          catalogEntry: entry ?? agent.catalogEntry,
          modelSwitch: AgentModelSwitch(
            model: true, controls: ["effort", "mode"], persistence: "default", nowModel: model.id,
            nowControls: ["mode": words["mode"] ?? "off"])),
        color: bubble.color, runKey: bubble.runKey, profileSet: bubble.profileSet)
    }

    func door(_ bubble: FieldBubble) -> PaneHeaderDoor? {
      guard let agent = bubble.agent else { return nil }
      let answer: JSONValue =
        words["answer"].map { .object(["status": .string("rejected"), "reason": .string($0)]) }
        ?? .object(["status": .string("sent")])
      let models = Self.list(agent.provider)
      func after<Answer>(_ read: () throws -> Answer) async throws -> Answer {
        try await Task.sleep(for: .milliseconds(300))
        return try read()
      }
      return PaneHeaderDoor(
        models: { try await after { try AgentModelsResult(json: models) } },
        ask: { _ in try await after { try AgentSwitchModelResult(json: answer) } },
        context: { try await after { try AgentContextResult(json: JSONValue.parse(Data(Self.context.utf8))) } },
        spend: { _ in try await after { try AgentSpendResult(json: Self.spend) } },
        desktop: "Studio")
    }

    // MARK: - The agent's models

    private typealias Model = (id: String, label: String, levels: [String])

    private static func models(_ agent: AgentProvider) -> [Model] {
      let levels = ["low", "medium", "high", "xhigh", "max"]
      guard let held = EffortLook.of(agent.rawValue).held else {
        return [
          ("opus", "Opus 5.6", levels), ("fable", "Fable 5.2", levels), ("sonnet", "Sonnet 5.6", levels),
          ("haiku", "Haiku 5.5", []),
        ]
      }
      return [
        ("astra", "GPT-6.3-Astra", levels + ["ultra", held]), ("sol", "GPT-6.2-Sol", levels + ["ultra"]),
        ("luna", "GPT-6-Luna", levels),
      ]
    }

    private static let lines = [
      "low": "Fast responses with lighter reasoning", "medium": "Balances speed and reasoning depth",
      "high": "Greater depth for complex problems", "xhigh": "Extra high depth for complex problems",
      "max": "Maximum depth, uses limits faster", "ultra": "Delegates by itself, uses limits faster",
      "persistent": "Keeps working until put to sleep",
    ]

    private static func list(_ agent: AgentProvider) -> JSONValue {
      let look = EffortLook.of(agent.rawValue)
      func control(_ role: String, _ values: [String], _ said: [String: String]) -> JSONValue {
        .object([
          "id": .string(role), "label": .string(role.capitalized), "role": .string(role),
          "values": .array(
            values.map { id in
              var value = ["id": JSONValue.string(id), "label": .string(id)]
              value["description"] = said[id].map(JSONValue.string)
              return .object(value)
            }),
        ])
      }
      let models = Self.models(agent).map { model in
        var controls: [JSONValue] = []
        if !model.levels.isEmpty {
          controls.append(control("effort", model.levels, look.lines.isEmpty ? lines : [:]))
          if let setting = look.setting { controls.append(control(setting.role, ["on", "off"], [:])) }
        }
        return JSONValue.object([
          "id": .string(model.id), "label": .string(model.label), "controls": .array(controls),
        ])
      }
      return .object([
        "provider": .string(agent.rawValue), "refreshing": .bool(false),
        "catalog": .object([
          "provider": .string(agent.rawValue), "cwd": .string(""),
          "observedAt": .string("2026-12-22T00:00:00.000Z"),
          "source": .object(["kind": .string("fixture"), "freshness": .string("fresh")]),
          "completeness": .string("complete"), "customModels": .bool(false), "models": .array(models),
        ]),
      ])
    }

    // MARK: - What is in the window

    private static let context = """
      {"usedTokens": 92000, "windowTokens": 400000, "compactsAtTokens": 367000, "parts": [
      {"id": "system", "name": "System", "tokens": 14900, "rows": [
      {"name": "Built-in tools", "tokens": 11400}, {"name": "System prompt", "tokens": 3500}]},
      {"id": "mcp", "name": "MCP servers", "tokens": 1100, "count": 4, "rows": [
      {"name": "vibefield", "kind": "vibefield", "count": 56, "tokens": 630, "holds": [
      {"name": "canvas_list"}, {"name": "canvas_place"}, {"name": "browser_open"}, {"name": "browser_read"}]},
      {"name": "context7", "count": 2, "tokens": 40, "holds": [
      {"name": "resolve-library-id", "tokens": 24}, {"name": "query-docs", "tokens": 16}]},
      {"name": "figma", "count": 46, "tokens": 430, "holds": [
      {"name": "get_design_context", "tokens": 83}, {"name": "use_figma", "tokens": 64},
      {"name": "get_screenshot", "tokens": 41}, {"name": "get_variable_defs", "tokens": 30},
      {"name": "get_metadata", "tokens": 22}, {"name": "get_comments", "tokens": 15},
      {"name": "create_branch", "tokens": 11}, {"name": "export_video", "tokens": 9}]},
      {"name": "vercel", "off": "Not signed in"}]},
      {"id": "skills", "name": "Skills", "tokens": 10000, "count": 101, "rows": [
      {"name": "Vercel", "kind": "plugin", "count": 31, "tokens": 4300, "holds": [
      {"name": "ai-sdk", "tokens": 260}, {"name": "vercel-cli", "tokens": 210}, {"name": "workflow", "tokens": 170}]},
      {"name": "Yours", "kind": "yours", "count": 38, "tokens": 3400, "holds": [
      {"name": "find-skills", "tokens": 91}, {"name": "plain-words", "tokens": 74}]},
      {"name": "The agent's own", "kind": "agent", "count": 20, "tokens": 1500, "holds": [
      {"name": "code-review", "tokens": 236}, {"name": "loop", "tokens": 98}]},
      {"name": "vibe-field", "kind": "project", "count": 5, "tokens": 500, "holds": [
      {"name": "land", "tokens": 120}, {"name": "gate", "tokens": 105}]},
      {"name": "VibeField", "kind": "vibefield", "count": 7, "tokens": 300, "holds": [
      {"name": "boards", "tokens": 52}, {"name": "sparks", "tokens": 44}]}]},
      {"id": "instructions", "name": "Instructions", "tokens": 22100, "count": 4, "rows": [
      {"name": "CLAUDE.md", "of": "vibe-field", "tokens": 12300}, {"name": "MEMORY.md", "tokens": 7100},
      {"name": "CLAUDE.md", "of": "project100", "tokens": 1400}, {"name": "CLAUDE.md", "of": "Yours", "tokens": 1300}]},
      {"id": "conversation", "name": "Conversation", "tokens": 43900, "rows": [
      {"name": "Tool results", "tokens": 21300}, {"name": "Tool calls", "tokens": 9800},
      {"name": "Replies", "tokens": 8700}, {"name": "Your messages", "tokens": 4100}]}]}
      """

    // MARK: - What it has used

    /// Micro-dollars by kind.
    private struct Used {
      var write = 0.0
      var read = 0.0
      var output = 0.0

      var micro: Double { write + read + output }
      /// at 8, 0.2 and 20 dollars a million
      var tokens: Double { write / 8 + read / 0.2 + output / 20 }

      static func + (a: Used, b: Used) -> Used {
        Used(write: a.write + b.write, read: a.read + b.read, output: a.output + b.output)
      }

      func json(_ more: [String: JSONValue] = [:]) -> JSONValue {
        func amount(_ micro: Double, _ tokens: Double) -> JSONValue {
          .object(["tokens": .int(Int64(tokens)), "costMicroUsd": .int(Int64(micro))])
        }
        return .object(
          more.merging([
            "tokens": .int(Int64(tokens)), "costMicroUsd": .int(Int64(micro)),
            "byKind": .object([
              "cacheWrite": amount(write, write / 8), "cacheRead": amount(read, read / 0.2),
              "output": amount(output, output / 20),
            ]),
          ]) { $1 })
      }
    }

    /// 65 minutes in steps of 30 seconds, worked in five stretches.
    private static let length: Int64 = 3_900_000
    private static let step: Int64 = 30_000
    private static let steps: [(at: Int64, used: Used)] = {
      let worked = [0..<13, 18..<46, 58..<68, 82..<110, 117..<127].joined()
      return worked.enumerated().map { nth, at in
        let read = 160 * Double(nth + 40)
        return (Int64(at), Used(write: nth == 0 ? 385_000 : 7300, read: read, output: 12_700))
      }
    }()
    private static let used = steps.reduce(Used()) { $0 + $1.used }

    private static let spend: JSONValue = {
      let start: Int64 = 1_797_900_000_000
      let coverage: [String: JSONValue] = [
        "coverage": .string("complete"), "unpricedTokens": .int(0), "unrecordedOutput": .int(0),
      ]
      func json(_ steps: [(at: Int64, used: Used)]) -> JSONValue {
        .array(steps.map { $0.used.json(["at": .int(start + $0.at * step), "workedMs": .int(step)]) })
      }
      /// a subagent that used `share` of what those steps did
      func member(_ kind: String, _ at: Range<Int64>, _ share: Double) -> JSONValue {
        let steps = Self.steps.filter { at.contains($0.at) }.map { step in
          (
            at: step.at,
            used: Used(write: step.used.write * share, read: step.used.read * share, output: step.used.output * share)
          )
        }
        let used = steps.reduce(Used()) { $0 + $1.used }
        return used.json(
          coverage.merging([
            "id": .string(kind), "root": .bool(false), "kind": .string(kind), "steps": json(steps),
          ]) { $1 })
      }
      let session = used.json(coverage)
      return .object([
        "sinceMs": .int(0), "untilMs": .int(start + length), "stepMs": .int(step), "truncated": .bool(false),
        "sessions": .array([
          .object([
            "key": .string("fixture"), "provider": .string("fixture"), "total": session, "window": session,
            "workedMs": .int(Int64(steps.count) * step),
            "open": .array([
              .object(["fromMs": .int(start), "toMs": .int(start + length), "openMs": .int(length)])
            ]),
            "steps": json(steps),
            "members": .array([member("general-purpose", 86..<104, 0.85), member("Explore", 20..<27, 0.2)]),
          ])
        ]),
      ])
    }()
  }
#endif
