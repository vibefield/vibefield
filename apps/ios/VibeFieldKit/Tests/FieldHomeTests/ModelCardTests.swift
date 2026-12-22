import FieldAgents
import FieldProduct
import Testing

@testable import FieldHome

@Suite("the model card stands on the agent's own list and on what its run's row says")
struct ModelChoiceTests {
  private static func models(_ name: String) throws -> [AgentModelChoice] {
    try #require(AgentModelsResult(json: HomeFixture.json(name)).catalog?.models)
  }

  private static func offer(_ now: String?, controls: [String] = ["effort"], mode: String? = nil) -> AgentModelSwitch {
    AgentModelSwitch(
      model: true, controls: controls, persistence: "default", nowModel: now,
      nowControls: mode.map { ["mode": $0] } ?? [:])
  }

  @Test("its words say a refusal as the phone does, and any other reason as the owner said it")
  func theWords() {
    #expect(ModelSwitch.refusal("blocked") == "It's waiting on an answer. Ask again after.")
    #expect(ModelSwitch.refusal("no such model") == "It couldn't take that: no such model.")
    // the owner's sentence keeps one full stop, never two
    #expect(ModelSwitch.refusal("not offered.") == "It couldn't take that: not offered.")
    #expect(ModelSwitch.unreachable("studio") == "Couldn't reach studio.")
    #expect(ModelSwitch.waits("Atlas") == "Atlas takes it when this turn ends.")
    #expect(ModelSwitch.waits("") == "The agent takes it when this turn ends.")
    #expect(ModelSwitch.noSwitch("Atlas") == "Atlas's model can't be changed from here.")
    #expect(ModelSwitch.noSwitch("") == "This agent's model can't be changed from here.")
  }

  @Test("the serving model is the last that runs the one its row names, since a default stands before its model")
  func theServingModel() throws {
    let models = try Self.models("agent-models.resolved")
    func serving(_ now: String?, _ word: String = "Opus 5.6") -> String? {
      ModelSwitch.serving(models, of: HeaderFixture.run(model: word, offer: Self.offer(now)))?.id
    }
    #expect(serving("claude-opus-5-6") == "opus")
    #expect(serving("sonnet") == "sonnet")
    #expect(serving("claude-opus-4-9") == nil)
    // a row with no id goes by its word, the label's or the id's
    #expect(serving(nil, "Haiku") == "haiku")
    #expect(serving(nil) == nil)
  }

  @Test("the effort is the serving model's own, and with no serving model the one every model has")
  func theEffort() throws {
    let codex = try Self.models("agent-models.levels")
    func effort(_ models: [AgentModelChoice], _ now: String?) -> [String]? {
      let bubble = HeaderFixture.run(offer: Self.offer(now))
      return ModelChoice(models, of: bubble, asks: HeaderAsks()).effort?.values.map { $0.id }
    }
    #expect(effort(codex, "gpt-6-luna") == ["low", "medium", "high", "xhigh", "max"])
    #expect(effort(codex, "gpt-6.1-sol") == ["low", "medium", "high", "xhigh", "max", "ultra"])
    #expect(effort(codex, "another") == nil)
    let luna = try #require(codex.last)
    #expect(effort([luna, luna], "another") == ["low", "medium", "high", "xhigh", "max"])
    // the agent's own list says a model has none
    #expect(effort(try Self.models("agent-models.resolved"), "claude-haiku-5-5") == nil)
    // and a run whose switch changes no effort shows none
    let fixed = HeaderFixture.run(offer: Self.offer("gpt-6-luna", controls: []))
    #expect(ModelChoice(codex, of: fixed, asks: HeaderAsks()).effort == nil)
  }

  @Test("a model that was asked for shows its own levels at once, and one it lacks falls to its default")
  func aModelAskedFor() throws {
    let models = try Self.models("agent-models.levels")
    let bubble = HeaderFixture.run(
      agent: "codex", effort: AgentEffort(value: "ultra"), offer: Self.offer("gpt-6.1-sol"))
    let now = ModelChoice(models, of: bubble, asks: HeaderAsks())
    #expect(now.level == "ultra")
    #expect(!now.levelAsked)

    var asks = HeaderAsks()
    asks.ask(now.ask(try #require(models.last)))
    let next = ModelChoice(models, of: bubble, asks: asks)
    #expect(next.chosen?.id == "gpt-6-luna")
    #expect(next.effort?.values.count == 5)
    #expect(next.level == "medium")
    #expect(next.levelAsked)

    // a level only the model that was asked for has goes with it if it is refused
    let back = ModelChoice(models, of: HeaderFixture.run(offer: Self.offer("gpt-6-luna")), asks: HeaderAsks())
    #expect(back.ask(level: "max")?.outlives == true)
    var other = HeaderAsks()
    other.ask(back.ask(try #require(models.first)))
    let ahead = ModelChoice(models, of: HeaderFixture.run(offer: Self.offer("gpt-6-luna")), asks: other)
    #expect(ahead.ask(level: "ultra")?.outlives == false)
    #expect(ahead.ask(level: "max")?.outlives == true)
  }

  @Test("the pill says the level that a model asked for stands at too, and none beside a model that has no efforts")
  func whatThePillSays() throws {
    func levels(_ list: String, now: String, at level: String, ask model: String) throws -> [HeaderReadout.Level] {
      let bubble = HeaderFixture.run(
        effort: AgentEffort(value: level), offer: Self.offer(now, controls: ["effort", "mode"], mode: "on"))
      let models = try Self.models(list)
      let choice = ModelChoice(models, of: bubble, asks: HeaderAsks())
      var asks = HeaderAsks()
      asks.ask(choice.ask(try #require(models.first { $0.id == model })))
      return try #require(HeaderReadout(bubble, asks: asks)).levels
    }
    let claude = "agent-models.resolved", opus = "claude-opus-5-6"
    #expect(try levels(claude, now: opus, at: "high", ask: "sonnet").first == .init(id: "high", asked: false))
    #expect(try levels(claude, now: opus, at: "high", ask: "haiku").isEmpty)
    let luna = try levels("agent-models.levels", now: "gpt-6.1-sol", at: "ultra", ask: "gpt-6-luna")
    #expect(luna.first == .init(id: "medium", asked: true))
  }

  @Test("the row has said a model by any of its names, and a level by its id")
  func whatTheRowSays() throws {
    let models = try Self.models("agent-models.resolved")
    let choice = ModelChoice(models, of: HeaderFixture.run(offer: Self.offer("sonnet")), asks: HeaderAsks())
    let sonnet = choice.ask(try #require(models.first { $0.id == "sonnet" }))
    #expect(sonnet.change == .model(id: "sonnet"))
    let said = ["claude-sonnet-5-6", "sonnet", "claude-opus-5-6"].map { now in
      HeaderReadout.stands(sonnet, of: HeaderFixture.run(offer: Self.offer(now)))
    }
    #expect(said == [true, true, false])
    #expect(HeaderReadout.stands(sonnet, of: HeaderFixture.run(model: "Sonnet", offer: nil)))
    let max = try #require(choice.ask(level: "max"))
    #expect(max.change == .control(id: "effort", value: "max"))
    #expect(!HeaderReadout.stands(max, of: HeaderFixture.run()))
    #expect(HeaderReadout.stands(max, of: HeaderFixture.run(effort: AgentEffort(value: "max"))))
  }

  @Test("what is checked stands already; a default that runs the same model is asked for all the same")
  func whatStandsAlready() throws {
    let models = try Self.models("agent-models.resolved")
    let bubble = HeaderFixture.run(offer: Self.offer("claude-opus-5-6", controls: ["effort", "mode"], mode: "off"))
    let choice = ModelChoice(models, of: bubble, asks: HeaderAsks())
    let stands = models.map { choice.ask($0).stands ? $0.id : nil }.compactMap { $0 }
    #expect(stands == ["opus"])
    #expect(models.first?.resolvedModelId == "claude-opus-5-6")
    let levels = ["high", "max"].map { choice.ask(level: $0)?.stands }
    #expect(levels == [true, false])
  }

  @Test("a setting beside the effort stands where the list has it and the run can change it, on, off or not known")
  func theSetting() throws {
    let model = try AgentModelChoice(
      json: .object([
        "id": .string("big"), "label": .string("Big"),
        "controls": .array([
          .object([
            "id": .string("ultracode"), "label": .string("Ultracode"), "role": .string("mode"),
            "values": .array([.object(["id": .string("on")]), .object(["id": .string("off")])]),
            "defaultValue": .string("off"),
          ])
        ]),
      ]))
    func choice(_ mode: String?, controls: [String] = ["effort", "mode"], asked: String? = nil) -> ModelChoice {
      var asks = HeaderAsks()
      if let asked { asks.ask(HeaderFixture.mode(asked)) }
      return ModelChoice(
        [model], of: HeaderFixture.run(offer: Self.offer("big", controls: controls, mode: mode)), asks: asks)
    }
    let on = [choice("on").modeOn, choice("off").modeOn, choice(nil).modeOn, choice("off", asked: "on").modeOn]
    #expect(on == [true, false, nil, true])
    #expect(choice("off", asked: "on").modeAsked)
    #expect(!choice("on").modeAsked)
    #expect(choice("on", controls: ["effort"]).mode == nil)
    // what no row says stays not known when another model is asked for, whatever its list calls the default
    let other = HeaderFixture.run(offer: Self.offer("small", controls: ["effort", "mode"]))
    var asks = HeaderAsks()
    asks.ask(ModelChoice([model], of: other, asks: asks).ask(model))
    let next = ModelChoice([model], of: other, asks: asks)
    #expect(next.chosen?.id == "big")
    #expect(next.modeOn == nil)
    #expect(!next.modeAsked)
    #expect(choice(nil).ask(mode: true)?.change == .control(id: "ultracode", value: "on"))
  }
}
