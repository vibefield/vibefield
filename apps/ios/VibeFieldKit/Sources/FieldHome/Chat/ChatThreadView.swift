import FieldDesign
import FieldHistory
import FieldMarkdown
import FieldProduct
import SwiftUI

// IOS-12c (PC-D2, PC-L1, PC-L4; DESIGN.md §8 "The phone's Chat" → the thread, ruled 2026-11-06 09:35:20Z; §9 "Chat on
// the phone") — THE THREAD'S PAGE: the head on the bar's glass (back, the face at 30, the thread's ONE live face on a
// stage of its own; the name over its status word; Wake while it sleeps; ⋯), the flow the Mac's fold draws, and the
// composer in the bar's place. Every row of the flow is the Mac's at touch pitch; every face in it is a still.
// SA-12 (2026-12-25): ⋯ opens the spark's profile (`SparkProfileCard`), which holds the acts its menu held.
// IOS-12d (PC-D4 A; §8 the thread's card): what waits on you stands at the foot, between the flow and the composer, one
// card at a time in the Mac's order (its own run's ask first, then the oldest), answered in place.
// HR-V7 (vfp-6b, 2026-11-28; DESIGN.md §8 "The phone's Chat", the thread, pictures and videos, "No second road") — the
// page draws the thread's model (`ChatThread.model`): the Mac's rows placed by the Mac's rule from History's turns and
// VibeField's facts, or the thread's place held in History's own hold. It holds no rule of its own.

struct ChatThreadView: View {
  let entry: SparkEntry
  let feed: ChatFeed
  /// The spark's desktop, when it is away: its line stands at the top, and the draft waits under its own (Q7).
  let away: ChatAway?
  let onOpenPane: (AgentRemoteRow) -> Void
  /// IOS-12d — the field has a pane for this run key (HomeScreen's, through ChatPage); until it says, every run has.
  let paneOpens: (String) -> Bool

  @State private var model: ChatThread
  @State private var arrival = ChatArrival()
  @State private var atFoot = true
  /// The flow keeps its foot in view until you read up the page.
  @State private var following = true
  /// The stretches opened, by their rows' identities on the page (`ChatThreads.drawn`).
  @State private var opened: Set<String> = []
  /// HR-V7 — the flow's head is in view: resting there asks for what is older.
  @State private var atTop = false
  @State private var scroll = ScrollPosition(edge: .bottom)
  @State private var column: CGFloat = 0
  /// IOS-12f's M-f2 — the page above the composer: how tall @'s box may stand.
  @State private var atRoom: CGFloat = 0
  /// SA-12 — the spark's profile hangs from ⋯.
  @State private var profileOpen = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// Nonisolated: the column's width is reckoned from it in `onGeometryChange`'s Sendable transform (the 11-06 rule).
  nonisolated static let side: CGFloat = 16
  static let lead: CGFloat = 28
  static let leadGap: CGFloat = 12
  static let rowGap: CGFloat = 14
  static let headFace: CGFloat = 30
  /// The stage round the head's face: half again its box, as a still's picture is (§2.10), so its ring and its badge are
  /// whole.
  static let headStage: CGFloat = SparkStills.box(size: headFace)
  /// Your words at most this share of the column (§8).
  static let bubbleShare: CGFloat = 0.82

  init(
    entry: SparkEntry, feed: ChatFeed, away: ChatAway?, onOpenPane: @escaping (AgentRemoteRow) -> Void,
    paneOpens: @escaping (String) -> Bool = { _ in true }
  ) {
    self.entry = entry
    self.feed = feed
    self.away = away
    self.onOpenPane = onOpenPane
    self.paneOpens = paneOpens
    _model = State(initialValue: ChatThread(spark: entry.spark.id, feed: feed))
    _scroll = State(initialValue: ScrollPosition(edge: Self.opensAt == .top ? .top : .bottom))
  }

  /// Where the flow opens and stays as it grows: at its foot (DEBUG: the stills' `-vf-chat-at-top`, at its head).
  static var opensAt: UnitPoint {
    #if DEBUG
      if ChatFixtureDoor.atTop { return .top }
    #endif
    return .bottom
  }

  private var name: String { entry.spark.name }

  /// ES-5d — left waiting where this send could not go, so the thread's next opening still sends it.
  private func sendFirstJob() async {
    guard away == nil, !model.busy, let job = feed.takeFirstJob(of: entry.spark.id) else { return }
    await model.send(entry, away: away, words: job)
  }

  /// IOS-12f's M-f2 — @'s box, while an agent's menu or an @ stands.
  private func atSurface(_ place: ChatAtPlace?) -> ChatAtView? {
    let content: ChatAtContent
    if let menu = model.menu {
      content = .menu(rows: model.menuRows(menu), effort: model.menuEffort(menu))
    } else if let place {
      content = .list(model.atList(place, entry: entry))
    } else {
      return nil
    }
    return ChatAtView(
      content: content, room: max(atRoom - ChatAtView.foot, 0),
      onAgent: { row in
        guard let place else { return }
        Task { await model.take(row, at: place) }
      },
      onSession: { row in
        guard let place else { return }
        model.take(row, at: place)
      },
      onModel: { model.chooseModel($0) },
      onEffort: { model.chooseEffort($0) })
  }

  var body: some View {
    TimelineView(.periodic(from: .now, by: 60)) { context in
      let now = Int64((context.date.timeIntervalSince1970 * 1000).rounded())
      page(model.model(entry, away: away, now: now), preview: model.preview(now: now))
    }
    // a tap outside @'s box folds it and keeps what was typed; the flow takes its touches again once it has
    .overlay {
      if model.menu != nil || model.atPlace(of: entry.spark) != nil {
        Color.clear.contentShape(Rectangle()).onTapGesture { model.foldAt() }
      }
    }
    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { atRoom = $0 }
    .background(ChromePalette.paper.ignoresSafeArea())
    .safeAreaInset(edge: .bottom, spacing: 0) {
      let card = ChatNeeds.thread(
        entry, answering: feed.answering, reduced: reduceMotion, handles: model.handles(entry))
      let place = model.atPlace(of: entry.spark)
      VStack(spacing: 12) {
        if let card {
          ChatNeedsCardView(
            card: card, place: .thread,
            away: away.map { ChatNeedsWords.away($0.name, $0.standing, device: DeviceWord.current) },
            labels: feed.labels,
            onAct: { choice in
              feed.press(card.item, choice: choice, spark: entry.spark.id, names: card.names)
            },
            onPane: { openPane(of: card.item) },
            onOpen: nil
          )
          .padding(.horizontal, Self.side)
          .transition(reduceMotion ? .opacity : .opacity.combined(with: .offset(y: 8)))
        }
        ChatComposer(
          parts: $model.parts, caret: $model.caret, name: name, away: away, busy: model.busy, note: model.sendNote,
          pending: place.map { "@\($0.query)" }, at: atSurface(place),
          onChip: { offset in Task { await model.openMenu(at: offset) } },
          onSend: { Task { await model.send(entry, away: away) } })
      }
      .animation(reduceMotion ? .easeInOut(duration: 0.12) : .easeOut(duration: 0.24), value: card?.id)
    }
    .overlay { profile }
    // ES-5d (ES-D2 A): a job the night carried is sent as Send sends it, once, and only now the spark has hatched
    .task(id: entry.spark.id) { await sendFirstJob() }
    .navigationBarTitleDisplayMode(.inline)
    .toolbar { head }
    .onAppear {
      model.open(device: entry.spark.device)
      // SA-12: its profile says the agent by the catalog's label, whichever desktop keeps the spark
      feed.wantLabels(again: true)
      #if DEBUG
        // the stills under `-vf-mock`: a held draft stands as typed, the caret at its end, so an @ in it opens the list
        if let words = ChatFixtureDoor.draft, model.parts.isEmpty {
          model.draft = words
          model.caret = words.utf16.count
        }
        if let parts = ChatFixtureDoor.draftParts, model.parts.isEmpty { model.parts = parts }
        if ChatFixtureDoor.openAgentMenu { Task { await model.openMenu(at: ChatFixtureDoor.agentChipOffset) } }
        if ChatFixtureDoor.openProfile { profileOpen = true }
      #endif
    }
    .task { await model.readSets(on: entry.spark) }
    .onDisappear { model.close() }
    .onChange(of: model.atOffset) { _, offset in
      model.atMoved()
      if offset != nil { Task { await model.readSets(on: entry.spark) } }
    }
    .onChange(of: model.parts) { model.partsMoved() }
    .onChange(of: feed.doorTurn) {
      model.redial(device: entry.spark.device)
      Task { await model.readSets(on: entry.spark) }
    }
    .onChange(of: model.reading) {
      model.settleRecord()
      model.follow()
    }
  }

  // MARK: - The head

  @ToolbarContentBuilder
  private var head: some ToolbarContent {
    ToolbarItem(placement: .principal) {
      HStack(spacing: 10) {
        // the thread's one live face, on a stage of its own (one stage per screen: every face in the flow is a still)
        SparkStageHost {
          SparkFaceView(
            seed: entry.spark.seed, status: entry.status.rawValue, size: Self.headFace,
            live: ChatRow.atWork.contains(entry.status)
          )
          .frame(width: Self.headStage, height: Self.headStage)
        }
        .frame(width: Self.headFace, height: Self.headFace)
        VStack(alignment: .leading, spacing: 1) {
          Text(name)
            .font(ChromeType.sans(17, .semibold))
            .foregroundStyle(ChromePalette.ink)
            .lineLimit(1)
          Text(headWord)
            .font(ChromeType.sans(13))
            .foregroundStyle(headAttention ? ChromePalette.attention : ChromePalette.inkTertiary)
            .lineLimit(1)
        }
      }
      .accessibilityElement(children: .combine)
    }
    ToolbarItemGroup(placement: .topBarTrailing) {
      if ChatThreadActs.head(entry) == .wake {
        Button {
          act(.wake)
        } label: {
          HStack(spacing: 6) {
            // the session act's glyph, never under 15 (SG-D2 (a), 2026-12-01; 14 until then)
            FieldGlyph(.resume, size: 16)
            Text(ChatWords.wake).font(ChromeType.sans(15, .medium))
          }
        }
        .disabled(model.busy)
      }
      // SA-12: it always stands, for a spark always has a profile
      Button {
        // a press outside @'s box folds it, and one card stands at a time
        model.foldAt()
        profileOpen.toggle()
      } label: {
        FieldGlyph(.ellipsis, size: 22)
      }
      .accessibilityLabel(SparkProfileWords.open)
      .accessibilityValue(profileOpen ? "open" : "")
    }
  }

  // MARK: - Its profile

  /// SA-12 (2026-12-25; DESIGN.md §8 "The phone's Chat", ⋯) — the card ⋯ opens, 8 under the head and 16 from the side.
  /// A touch anywhere else on the page folds it, and does nothing more.
  private var profile: some View {
    ZStack(alignment: .topTrailing) {
      if profileOpen {
        SparkProfileCard(
          profile: SparkProfile(entry, catalog: feed.agents), catalog: feed.agents, name: name, busy: model.busy,
          onAct: act,
          onClose: { profileOpen = false }
        )
        .transition(
          reduceMotion
            ? .opacity : .scale(scale: 0.94, anchor: UnitPoint(x: 0.9, y: 0)).combined(with: .opacity))
      }
    }
    .padding(.horizontal, Self.side)
    .padding(.top, 8)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
    .background {
      if profileOpen {
        Color.clear
          .contentShape(Rectangle())
          .gesture(DragGesture(minimumDistance: 0).onChanged { _ in profileOpen = false })
          .accessibilityHidden(true)
          // the page takes its touches again at once, while the card still fades
          .transition(.identity)
      }
    }
    .animation(reduceMotion ? .easeInOut(duration: 0.12) : FieldMotion.island(0.24), value: profileOpen)
  }

  /// An act of the profile's, or the head's own Wake: the card folds, and the act is done.
  private func act(_ act: ChatThreadAct) {
    profileOpen = false
    switch act {
    case .openPane:
      if let run = entry.run { onOpenPane(run) }
    case .wake:
      Task { await model.wake(entry.spark) }
    }
  }

  /// Answer in its pane (Q5): the asking run's session card on Field, found at the press; else the card says so.
  private func openPane(of item: NeedsItem) -> Bool {
    guard let run = feed.pane(of: item, opens: paneOpens) else { return false }
    onOpenPane(run)
    return true
  }

  /// The status's word, or "Waking…" while Wake runs, or the last act's refusal (§8: until the next act).
  private var headWord: String {
    if let note = model.headNote { return note }
    return model.waking ? ChatThreadWords.waking : entry.status.word
  }

  private var headAttention: Bool { model.headNote != nil || entry.needsYou }

  // MARK: - The page

  @ViewBuilder
  private func page(_ drawn: ChatThreadModel, preview: ChatStreamPreview?) -> some View {
    VStack(spacing: 0) {
      if let away, drawn.hold == nil {
        // PC-L4: the desktop's line, as the list says it, over what the phone holds
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Image(systemName: "moon").font(.system(size: 12, weight: .medium))
          Text(ChatWords.away(away.name, away.standing, carried: true, device: DeviceWord.current))
            .font(ChromeType.sans(13))
            .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(ChromePalette.inkSecondary)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20)
        .padding(.vertical, 8)
        .accessibilityElement(children: .combine)
      }
      if let hold = drawn.hold {
        holdPlace(hold)
      } else {
        rows(drawn.rows, preview: preview)
      }
    }
  }

  /// The thread's place held (§8 "No second road", the first read): History's own hold, the mark moving while work
  /// is under way and at rest otherwise, over its line and what stands under it. A record that can't be read keeps
  /// its line, 15 secondary, centred.
  @ViewBuilder
  private func holdPlace(_ hold: ChatThreadHold) -> some View {
    switch hold {
    case .unreadable(let line):
      said(line)
    case .reading, .away, .cannotShow, .unavailable:
      Color.clear
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .historyHold(Self.holdWords(hold), place: .root)
        .overlay {
          if case .unavailable(_, _, let act) = hold {
            Button(act) { model.retry() }
              .font(ChromeType.sans(15, .medium))
              .foregroundStyle(ChromePalette.ink)
              .offset(y: Self.actDrop)
          }
        }
    }
  }

  /// What History's hold says for a thread's hold.
  static func holdWords(_ hold: ChatThreadHold) -> HistoryOpening.Words {
    switch hold {
    case .reading(let line), .unreadable(let line):
      HistoryOpening.Words(line: line, resting: !hold.moving)
    case .away(let line, let under), .cannotShow(let line, let under), .unavailable(let line, let under, _):
      HistoryOpening.Words(line: line, sub: under, resting: !hold.moving)
    }
  }

  /// Try again stands under the hold's two lines: the mark's centre is the place's, then half its box, the line
  /// under it and what stands under that, then a gap of 20.
  static let actDrop: CGFloat =
    HistoryOpening.markBox.height / 2 + HistoryOpening.wordsUnder + HistoryOpening.lineSize * 1.3
    + HistoryOpening.subUnder + HistoryOpening.subSize * 1.3 + 20 + 11

  /// A reading said in the flow: 15 secondary, centred (§8).
  private func said(_ words: String) -> some View {
    Text(words)
      .font(ChromeType.sans(15))
      .foregroundStyle(ChromePalette.inkSecondary)
      .multilineTextAlignment(.center)
      .padding(.horizontal, 24)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func rows(_ items: [ChatThreadFlowItem], preview: ChatStreamPreview?) -> some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: Self.rowGap) {
        ForEach(ChatThreads.page(items, preview: preview, latest: model.latest)) { paged in
          switch paged {
          case .row(let drawn):
            row(drawn)
          case .preview(_, let text, let lead):
            growing(text, lead: lead)
          }
        }
      }
      .padding(.horizontal, Self.side)
      .padding(.top, 6)
      .padding(.bottom, 26)
      .onGeometryChange(for: CGFloat.self) { $0.size.width - 2 * Self.side } action: { column = $0 }
    }
    .scrollPosition($scroll)
    .defaultScrollAnchor(Self.opensAt, for: .sizeChanges)
    .defaultScrollAnchor(Self.opensAt, for: .initialOffset)
    .onScrollGeometryChange(for: CGFloat.self) { $0.contentSize.height } action: { _, _ in
      // the first offset is reckoned on the lazy stack's estimate, so rows laid out after it, and rows that land,
      // would leave the foot below the composer: while it follows, the flow keeps its foot in view
      if following, Self.opensAt == .bottom { scroll.scrollTo(edge: .bottom) }
    }
    .onScrollPhaseChange { _, phase in
      // a scroll of yours that comes to rest off the foot stops the following; one at the foot resumes it
      guard phase == .idle else { return }
      following = atFoot
      // HR-V7 — come to rest at the head: what is older is asked for (an older page, then an older session)
      if atTop, !atFoot { Task { await model.reachedTop() } }
    }
    .onScrollGeometryChange(for: Bool.self) { geometry in
      geometry.contentOffset.y + geometry.containerSize.height >= geometry.contentSize.height - 24
    } action: { _, foot in
      atFoot = foot
      if foot { arrival.read(items, atFoot: true) }
    }
    .onScrollGeometryChange(for: Bool.self) { $0.contentOffset.y <= 24 } action: { _, top in atTop = top }
    .onChange(of: items, initial: true) { _, now in
      arrival.read(now, atFoot: atFoot)
      #if DEBUG
        // the stills under `-vf-mock`: every stretch opens, as a press would open it
        if ChatFixtureDoor.openTools {
          opened.formUnion(ChatThreads.drawn(now).filter { $0.item.runKey != nil }.map(\.id))
        }
      #endif
    }
    .overlay(alignment: .bottom) {
      if arrival.count > 0 {
        Button {
          withAnimation(.easeOut(duration: 0.3)) { scroll.scrollTo(edge: .bottom) }
        } label: {
          Text(ChatThreadWords.arrival(arrival.count))
            .font(ChromeType.sans(15, .semibold))
            .monospacedDigit()
            .foregroundStyle(ChromePalette.keyOnInk)
            .padding(.horizontal, 16)
            .frame(height: 36)
            .background(Capsule().fill(ChromePalette.keyOnFill))
        }
        .padding(.bottom, 12)
        .transition(.opacity)
      }
    }
  }

  // MARK: - One row

  @ViewBuilder
  private func row(_ drawn: ChatDrawnRow) -> some View {
    switch drawn.item {
    case .earlier(_, _, let words):
      Button {
        model.showEarlier()
        Task { await model.reachedTop() }
      } label: {
        quiet(FieldGlyph(.chevron, size: 13, turn: 270), words)
      }
      .buttonStyle(.plain)
    case .day(_, let words), .conversation(_, let words):
      Text(words)
        .font(ChromeType.sans(12, .medium))
        .foregroundStyle(ChromePalette.inkTertiary)
        .frame(maxWidth: .infinity)
        .padding(.top, 14)
    case .honest(_, _, let words), .cleared(_, let words), .failed(_, _, let words), .compaction(_, _, _, let words, _):
      honest(words)
    case .hello(_, let seed, let status, let words, let starters):
      hello(seed: seed, status: status, words: words, starters: starters)
    case .prompt(_, _, _, let text, _, let chips, let receipt), .say(_, let text, let chips, let receipt):
      bubble(text, chips: chips, receipt: receipt)
    case .omitted(_, _, _, _, let words, let lead):
      HStack(alignment: .top, spacing: Self.leadGap) {
        face(lead)
        quiet(EmptyView(), words)
      }
    case .answer(_, let session, let turn, let reply, let lead):
      HStack(alignment: .top, spacing: Self.leadGap) {
        face(lead)
        ChatMarkdownView(blocks: ChatMarkdown.blocks(model.reply(session: session, turn: turn, row: reply) ?? ""))
      }
    case .run(let key, let session, let turn, let words, let first, let last, _, let lead):
      stretch(
        drawn.id, key: key, session: session, turn: turn, words: words, first: first, last: last, lead: lead)
    case .act(_, let what, let words, _, let lead):
      HStack(alignment: .top, spacing: Self.leadGap) {
        face(lead)
        if let glyph = Self.actGlyphs[what] {
          quiet(FieldGlyph(glyph, size: 14), words)
        } else {
          quiet(EmptyView(), words)
        }
      }
    case .thinking(_, let words, let lead):
      HStack(alignment: .top, spacing: Self.leadGap) {
        face(lead)
        HStack(spacing: 7) {
          ChatDots()
          Text(words)
            .font(ChromeType.sans(13))
            .foregroundStyle(ChromePalette.inkTertiary)
        }
        .frame(minHeight: 22)
        .accessibilityElement(children: .combine)
      }
    case .catchingUp(_, let words):
      ChatFlowHold(line: words)
    case .unavailable(_, let line, let under, let resting):
      // HR-V7 (2026-11-30) — no session held and History's service not serving: the Mac's state, in the flow
      ChatFlowHold(line: line, under: under, resting: resting)
    }
  }

  /// HR-V5b (vfp-9, 2026-11-28; DESIGN.md §8 "The phone's Chat", a reply as it arrives) — the reply as it arrives: its
  /// words as a landed reply's, its face leading where the landed reply's would, ending in the Mac's caret.
  private func growing(_ text: String, lead: Bool) -> some View {
    HStack(alignment: .top, spacing: Self.leadGap) {
      face(lead)
      ChatMarkdownView(blocks: ChatMarkdown.blocks(text), caret: true)
    }
  }

  /// The honest lines' look: the quiet lines' with no glyph, at the column's start.
  private func honest(_ words: String) -> some View {
    Text(words)
      .font(ChromeType.sans(13))
      .foregroundStyle(ChromePalette.inkTertiary)
      .frame(minHeight: 22, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
  }

  /// Your words, right, on the fill, with their chips and their receipt; a prompt typed in the terminal has none.
  private func bubble(_ text: String, chips: [SparkTranscriptChip], receipt: ChatReceipt?) -> some View {
    VStack(alignment: .trailing, spacing: 6) {
      ChatInk.text(text, chips: chips)
        .font(ChromeType.sans(15))
        .lineSpacing(3)
        .textRenderer(ChatInkRenderer())
        .foregroundStyle(ChromePalette.ink)
        .padding(.vertical, 10)
        .padding(.horizontal, 14)
        .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(ChromePalette.fill))
        .frame(maxWidth: column > 0 ? column * Self.bubbleShare : nil, alignment: .trailing)
      if let receipt {
        Text(receipt.words)
          .font(ChromeType.sans(11.5))
          .foregroundStyle(receipt.attention ? ChromePalette.attention : ChromePalette.inkTertiary)
      }
    }
    .frame(maxWidth: .infinity, alignment: .trailing)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(ChatThreadWords.bubble(text, receipt: receipt))
  }

  private func hello(seed: UInt32, status: SparkStatus, words: String, starters: [ChatStarter]) -> some View {
    HStack(alignment: .top, spacing: Self.leadGap) {
      SparkFaceView(seed: seed, status: status.rawValue, size: Self.lead)
      VStack(alignment: .leading, spacing: 8) {
        Text(words)
          .font(ChromeType.sans(17))
          .foregroundStyle(ChromePalette.ink)
          .fixedSize(horizontal: false, vertical: true)
        ForEach(starters, id: \.words) { starter in
          Button {
            Task { await model.send(entry, away: away, words: starter.words) }
          } label: {
            HStack(spacing: 8) {
              FieldGlyph(Self.glyph(starter.glyph), size: 16)
                .foregroundStyle(ChromePalette.inkSecondary)
              Text(starter.words)
                .font(ChromeType.sans(15, .medium))
                .foregroundStyle(ChromePalette.ink)
                .multilineTextAlignment(.leading)
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 48)
            .background(Capsule().fill(ChromePalette.menuSurface))
            .overlay(Capsule().strokeBorder(ChromePalette.cardHairline, lineWidth: 1))
          }
          .buttonStyle(.plain)
          .disabled(model.busy || away != nil)
        }
      }
    }
  }

  /// A stretch between replies: its line ("Used 3 tools", `code`), whose rows open in place when it is pressed, then
  /// its pictures and videos. A stretch with no tool left to count draws no line, and its media still stand.
  @ViewBuilder
  private func stretch(
    _ id: String, key: String, session: String, turn: String, words: String?, first: Double, last: Double, lead: Bool
  ) -> some View {
    let media = model.media(session: session, turn: turn, first: first)
    if words != nil || !media.isEmpty {
      HStack(alignment: .top, spacing: Self.leadGap) {
        face(lead)
        VStack(alignment: .leading, spacing: 6) {
          if let words {
            Button {
              if opened.contains(id) {
                opened.remove(id)
              } else {
                opened.insert(id)
                Task { await model.openRun(key: key, session: session, turn: turn, first: first, last: last) }
              }
            } label: {
              quiet(FieldGlyph(.code, size: 14), words)
            }
            .buttonStyle(.plain)
            .accessibilityValue(opened.contains(id) ? "open" : "")
            if opened.contains(id), let held = model.runRows[key] {
              runRows(held, key: key, session: session, turn: turn, first: first, last: last)
            }
          }
          if let chain = model.chain ?? model.heldChain, !media.isEmpty {
            ChatThreadMedia(
              media: media, session: session, chain: chain, column: max(column - Self.lead - Self.leadGap, 0),
              desktop: away?.name ?? feed.desktopName(entry.spark.device))
          }
        }
      }
    }
  }

  /// A stretch's rows opened in place (HR-V7, 2026-11-28; DESIGN.md §8 "Chat's thread", the tools' line, the shared
  /// view's `ConversationRunRows`): "Earlier steps" above them while older rows stand unread, "Reading…" while the
  /// first are read, and "Couldn't read these steps.", the whole line, when a read could not be had: a press on it
  /// asks again. Never a blank.
  @ViewBuilder
  private func runRows(
    _ held: ChatRunRows, key: String, session: String, turn: String, first: Double, last: Double
  ) -> some View {
    if held.cursor != nil {
      Button {
        Task { await model.earlierRun(key: key, session: session, turn: turn, first: first, last: last) }
      } label: {
        quiet(EmptyView(), ChatFlowWords.runEarlier)
      }
      .buttonStyle(.plain)
      .disabled(held.reading)
    }
    ForEach(Array(held.rows.enumerated()), id: \.offset) { _, tool in
      VStack(alignment: .leading, spacing: 2) {
        Text(tool.words)
          .font(ChromeType.sans(13))
          .foregroundStyle(ChromePalette.inkSecondary)
        if let detail = tool.detail {
          Text(detail)
            .font(ChromeType.mono(12.5))
            .foregroundStyle(ChromePalette.inkTertiary)
            .lineLimit(3)
        }
      }
    }
    if held.reading, held.rows.isEmpty {
      quiet(EmptyView(), ChatFlowWords.runReading)
    }
    if held.failed {
      Button {
        Task { await model.retryRun(key: key, session: session, turn: turn, first: first, last: last) }
      } label: {
        quiet(EmptyView(), ChatFlowWords.runFailed)
      }
      .buttonStyle(.plain)
    }
  }

  /// The lead's place: its face at 28, a still, or the gap it leaves.
  @ViewBuilder
  private func face(_ lead: Bool) -> some View {
    if lead {
      SparkFaceView(seed: entry.spark.seed, status: entry.status.rawValue, size: Self.lead)
    } else {
      Color.clear.frame(width: Self.lead, height: 1)
    }
  }

  /// A quiet line: its glyph at 14, then 7, then its words, 13 tertiary, 22 tall at least.
  private func quiet(_ glyph: some View, _ words: String) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 7) {
      glyph.alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }
      Text(words)
        .font(ChromeType.sans(13))
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
    }
    .foregroundStyle(ChromePalette.inkTertiary)
    .frame(minHeight: 22, alignment: .leading)
  }

  /// VibeField's own acts' glyphs (the Mac's `ACT_GLYPHS`): an act this build does not know has none.
  static let actGlyphs: [String: FieldGlyphName] = [
    "wake": .resume, "answer": .check, "notify": .message, "crew": .agents,
  ]

  static func glyph(_ starter: ChatStarter.Glyph) -> FieldGlyphName {
    switch starter {
    case .agents: .agents
    case .session: .session
    case .duplicate: .duplicate
    }
  }
}

// MARK: - Thinking…'s dots

/// Three dots, 6 round and 5 apart, in tertiary ink: a breath (§6), still under reduced motion.
struct ChatDots: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    HStack(spacing: 5) {
      ForEach(0..<3, id: \.self) { index in
        Circle()
          .fill(ChromePalette.inkTertiary)
          .frame(width: 6, height: 6)
          .phaseAnimator(reduceMotion ? [1.0] : [0.35, 1.0]) { dot, phase in
            dot.opacity(phase)
          } animation: { _ in
            .easeInOut(duration: 0.7).delay(Double(index) * 0.18)
          }
      }
    }
    .accessibilityHidden(true)
  }
}

// MARK: - Catching up…, and Not available in the flow

/// HR-D5 — while History's service reads again, the thread keeps what it holds and says so at its foot, in the hold's
/// sizes (§8, the first read): the living mark in its box of 99 × 44, its line 26 under it, 14 regular secondary.
/// HR-V7 (2026-11-30) — and the Not available state where no session is held and History's service is not serving,
/// in the same sizes: what stands under the line 4 under it, 12.5 regular tertiary, and the mark at rest for a service
/// that is not coming back by itself.
struct ChatFlowHold: View {
  let line: String
  var under: String?
  var resting = false
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    VStack(spacing: HistoryOpening.wordsUnder) {
      LivingMark(ground: LivingMark.Ground(scheme), width: HistoryOpening.markBox.width, resting: resting)
        .frame(width: HistoryOpening.markBox.width, height: HistoryOpening.markBox.height)
      VStack(spacing: HistoryOpening.subUnder) {
        Text(line)
          .font(ChromeType.sans(HistoryOpening.lineSize))
          .foregroundStyle(ChromePalette.inkSecondary)
        if let under {
          Text(under)
            .font(ChromeType.sans(HistoryOpening.subSize))
            .foregroundStyle(ChromePalette.inkTertiary)
        }
      }
      .multilineTextAlignment(.center)
    }
    .frame(maxWidth: .infinity)
    .padding(.vertical, 8)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(under.map { "\(line) \($0)" } ?? line)
  }
}

#if DEBUG
  extension ChatThreadFlowItem {
    /// A stretch's line's key, or none for every other row (the stills' `-vf-chat-open-tools`).
    fileprivate var runKey: String? {
      if case .run(let key, _, _, let words, _, _, _, _) = self, words != nil { key } else { nil }
    }
  }
#endif
