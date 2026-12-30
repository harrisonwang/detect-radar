import AppKit
import DetectRadarCore
import Foundation
import ServiceManagement

@MainActor
final class StatusBarController: NSObject, NSWindowDelegate {
    private var statusItem: NSStatusItem?
    private let panel = MenuBarPanel()
    private let contentView = PopoverContentView()
    private let probeClient = ProbeClient()
    private let aiClient = AIAvailabilityClient()
    private var monitor: NetworkEventMonitor?
    private var outsideClickMonitor: Any?
    private var spaceChangeObserver: NSObjectProtocol?
    private var lastResignCloseAt: Date = .distantPast

    private var snapshot: EgressSnapshot?
    private var isRefreshing = false
    private var lastRefreshAt: Date = .distantPast
    private var aiPanelExpanded = false
    private var isCheckingAI = false
    private var aiReport: AIAvailabilityReport?
    private var aiCheckTask: Task<Void, Never>?
    private let isBundledApp = Bundle.main.bundleURL.pathExtension == "app"
    private let language: AppLanguage

    init(language: AppLanguage = AppLanguage.resolve()) {
        self.language = language
        super.init()
    }

    func start() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = item.button {
            button.font = NSFont.monospacedDigitSystemFont(ofSize: NSFont.systemFontSize, weight: .medium)
            button.title = IPMasker.menuBarTitle(snapshot: nil, isLoading: true, language: language)
            button.toolTip = "DetectRadar"
            button.target = self
            button.action = #selector(togglePanel(_:))
            button.sendAction(on: [.leftMouseDown])
        }
        statusItem = item

        panel.delegate = self
        panel.embed(contentView: contentView)

        syncPanelContent(forceRebuild: true)

        spaceChangeObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.activeSpaceDidChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.closePanel()
            }
        }

        let monitor = NetworkEventMonitor(debounceSeconds: 3.0, cooldownSeconds: 10.0) { [weak self] _ in
            Task { @MainActor [weak self] in
                await self?.refresh(force: false)
            }
        }
        self.monitor = monitor
        monitor.start()

        Task {
            await refresh(force: true)
        }
    }

    func refresh(force: Bool) async {
        if isRefreshing { return }
        if force && Date().timeIntervalSince(lastRefreshAt) < 1.5 {
            return
        }

        let previousSnapshot = snapshot
        isRefreshing = true
        updateTitle()
        if previousSnapshot == nil {
            syncPanelContent(forceRebuild: false)
        }

        defer {
            isRefreshing = false
            lastRefreshAt = Date()
            updateTitle()
            syncPanelContent(forceRebuild: snapshot != previousSnapshot || previousSnapshot == nil)
        }

        snapshot = await probeClient.runProbe(language: language)
    }

    private func updateTitle() {
        statusItem?.button?.title = IPMasker.menuBarTitle(snapshot: snapshot, isLoading: isRefreshing, language: language)
    }

    private func syncPanelContent(forceRebuild: Bool) {
        let loginEnabled = isBundledApp && SMAppService.mainApp.status == .enabled
        contentView.configure(
            snapshot: snapshot,
            isRefreshing: isRefreshing,
            aiExpanded: aiPanelExpanded,
            isCheckingAI: isCheckingAI,
            aiReport: aiReport,
            language: language,
            launchAtLoginEnabled: loginEnabled,
            launchAtLoginAvailable: isBundledApp,
            forceRebuild: forceRebuild,
            onCopyIP: { [weak self] ip in
                self?.copyToPasteboard(ip)
            },
            onOpenIPv6Check: { [weak self] in
                self?.closePanel()
                self?.openIPv6Check()
            },
            onRetry: { [weak self] in
                Task { @MainActor [weak self] in
                    await self?.refresh(force: true)
                }
            },
            onToggleAI: { [weak self] in
                self?.toggleAIPanel()
            },
            onOpenWebHome: { [weak self] in
                self?.closePanel()
                self?.openWebHome()
            },
            onToggleLaunchAtLogin: { [weak self] in
                self?.toggleLaunchAtLogin()
            },
            onSilentRefresh: { [weak self] in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    if self.aiPanelExpanded {
                        async let exitDone: Void = self.refresh(force: true)
                        async let aiDone: Void = self.runAICheck(restartIfRunning: true)
                        _ = await (exitDone, aiDone)
                    } else {
                        await self.refresh(force: true)
                    }
                }
            },
            onClosePopover: { [weak self] in
                self?.closePanel()
            },
            onQuit: { [weak self] in
                self?.quitApp()
            }
        )
        let size = contentView.fittingPanelSize()
        if panel.isVisible {
            panel.resizeKeepingTopEdge(to: size)
        } else {
            panel.setContentSize(size)
        }
    }

    private func toggleAIPanel() {
        aiPanelExpanded.toggle()
        if aiPanelExpanded {
            let stale = aiReport.map { Date().timeIntervalSince($0.timestamp) >= 30.0 } ?? true
            if !isCheckingAI && stale {
                isCheckingAI = true
                syncPanelContent(forceRebuild: true)
                startAICheckTask()
                return
            }
        }
        syncPanelContent(forceRebuild: true)
    }

    private func startAICheckTask() {
        aiCheckTask?.cancel()
        aiCheckTask = Task { @MainActor [weak self] in
            await self?.runAICheck(restartIfRunning: false, alreadyMarkedChecking: true)
        }
    }

    private func runAICheck(restartIfRunning: Bool = false, alreadyMarkedChecking: Bool = false) async {
        if isCheckingAI && !alreadyMarkedChecking {
            if !restartIfRunning { return }
            aiCheckTask?.cancel()
            aiCheckTask = nil
        }
        isCheckingAI = true
        if !alreadyMarkedChecking {
            syncPanelContent(forceRebuild: true)
        }

        let report = await aiClient.runCheck(route: TunnelStateDetector.readLocalRouteState())
        guard !Task.isCancelled else { return }
        aiReport = report
        isCheckingAI = false
        syncPanelContent(forceRebuild: true)
    }

    @objc private func togglePanel(_ sender: AnyObject?) {
        guard let button = statusItem?.button else { return }
        if panel.isVisible {
            closePanel()
            return
        }
        if Date().timeIntervalSince(lastResignCloseAt) < 0.15 {
            return
        }

        syncPanelContent(forceRebuild: false)
        let size = contentView.fittingPanelSize()
        panel.position(relativeTo: button, contentSize: size)
        panel.orderFrontRegardless()
        panel.makeKey()
        panel.makeFirstResponder(contentView)
        DispatchQueue.main.async { [weak self] in
            guard let self, self.panel.isVisible else { return }
            self.statusItem?.button?.highlight(true)
        }
        installOutsideClickMonitor()

        let stale = Date().timeIntervalSince(lastRefreshAt) >= 2.0
        if !isRefreshing && (snapshot == nil || snapshot?.errorMessage != nil || stale) {
            Task { @MainActor [weak self] in
                await self?.refresh(force: false)
            }
        }
    }

    private func closePanel() {
        guard panel.isVisible else {
            removeOutsideClickMonitor()
            statusItem?.button?.highlight(false)
            return
        }
        panel.orderOut(nil)
        statusItem?.button?.highlight(false)
        removeOutsideClickMonitor()
    }

    private func isMouseInsideStatusButton() -> Bool {
        guard let button = statusItem?.button, let buttonWin = button.window else { return false }
        let buttonScreenRect = buttonWin.convertToScreen(button.convert(button.bounds, to: nil))
        return buttonScreenRect.contains(NSEvent.mouseLocation)
    }

    private func installOutsideClickMonitor() {
        removeOutsideClickMonitor()
        outsideClickMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self, self.panel.isVisible else { return }
                if self.isMouseInsideStatusButton() {
                    return
                }
                self.closePanel()
            }
        }
    }

    private func removeOutsideClickMonitor() {
        if let monitor = outsideClickMonitor {
            NSEvent.removeMonitor(monitor)
            outsideClickMonitor = nil
        }
    }

    func windowDidResignKey(_ notification: Notification) {
        guard panel.isVisible else { return }
        if isMouseInsideStatusButton() {
            lastResignCloseAt = Date()
        }
        closePanel()
    }

    private func copyToPasteboard(_ text: String) {
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString(text, forType: .string)
    }

    private func openIPv6Check() {
        let url = ProbeEndpoints(language: language).ipv6CheckURL
        NSWorkspace.shared.open(url)
    }

    private func openWebHome() {
        NSWorkspace.shared.open(ProbeEndpoints(language: language).webHomeURL)
    }

    private func toggleLaunchAtLogin() {
        guard isBundledApp else { return }
        do {
            if SMAppService.mainApp.status == .enabled {
                try SMAppService.mainApp.unregister()
            } else {
                try SMAppService.mainApp.register()
            }
        } catch {
            NSSound.beep()
        }
        syncPanelContent(forceRebuild: true)
    }

    private func quitApp() {
        NSApplication.shared.terminate(nil)
    }
}

@MainActor
private final class MenuBarPanel: NSPanel {
    static let cornerRadius: CGFloat = {
        if #available(macOS 26.0, *) { return 16 }
        return 12
    }()

    init() {
        super.init(
            contentRect: NSRect(x: 0, y: 0, width: PopoverContentView.panelWidth, height: 168),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        level = .popUpMenu
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        isMovable = false
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    func embed(contentView inner: NSView) {
        let wrapper = NSView()
        wrapper.autoresizingMask = [.width, .height]
        inner.translatesAutoresizingMaskIntoConstraints = false
        wrapper.addSubview(inner)
        NSLayoutConstraint.activate([
            inner.topAnchor.constraint(equalTo: wrapper.topAnchor),
            inner.leadingAnchor.constraint(equalTo: wrapper.leadingAnchor),
            inner.trailingAnchor.constraint(equalTo: wrapper.trailingAnchor),
            inner.bottomAnchor.constraint(equalTo: wrapper.bottomAnchor),
        ])

        #if compiler(>=6.2)
        if #available(macOS 26.0, *) {
            let glass = NSGlassEffectView()
            glass.style = .regular
            glass.cornerRadius = Self.cornerRadius
            glass.autoresizingMask = [.width, .height]
            glass.contentView = wrapper
            contentView = glass
            return
        }
        #endif

        let effectView = NSVisualEffectView()
        effectView.material = .menu
        effectView.blendingMode = .behindWindow
        effectView.state = .active
        effectView.maskImage = Self.roundedMaskImage(cornerRadius: Self.cornerRadius)
        effectView.autoresizingMask = [.width, .height]
        effectView.wantsLayer = true
        effectView.layer?.cornerRadius = Self.cornerRadius
        effectView.layer?.masksToBounds = true
        effectView.addSubview(wrapper)
        wrapper.frame = effectView.bounds
        contentView = effectView
    }

    func position(relativeTo button: NSStatusBarButton, contentSize size: NSSize) {
        guard let buttonWindow = button.window else {
            setContentSize(size)
            return
        }
        let buttonRect = buttonWindow.convertToScreen(button.convert(button.bounds, to: nil))
        let screenFrame = (buttonWindow.screen ?? NSScreen.main)?.visibleFrame
            ?? NSRect(x: 0, y: 0, width: 1440, height: 900)

        let gapBelowBar: CGFloat = 5
        let edgeMargin: CGFloat = 8
        let rawX = round(buttonRect.midX - size.width / 2)
        let clampedX = min(
            max(rawX, screenFrame.minX + edgeMargin),
            screenFrame.maxX - size.width - edgeMargin
        )
        let y = round(buttonRect.minY - gapBelowBar - size.height)
        setFrame(NSRect(x: clampedX, y: y, width: size.width, height: size.height), display: true)
    }

    func resizeKeepingTopEdge(to size: NSSize) {
        let current = frame
        guard abs(current.width - size.width) > 0.5 || abs(current.height - size.height) > 0.5 else {
            return
        }
        let newY = round(current.maxY - size.height)
        setFrame(NSRect(x: current.minX, y: newY, width: size.width, height: size.height), display: true)
    }

    private static func roundedMaskImage(cornerRadius r: CGFloat) -> NSImage {
        let edge = r * 2 + 2
        let size = NSSize(width: edge, height: edge)
        let img = NSImage(size: size, flipped: false) { rect in
            NSColor.black.setFill()
            NSBezierPath(roundedRect: rect, xRadius: r, yRadius: r).fill()
            return true
        }
        img.capInsets = NSEdgeInsets(top: r, left: r, bottom: r, right: r)
        img.resizingMode = .stretch
        return img
    }
}

@MainActor
final class PopoverContentView: NSView {
    static let panelWidth: CGFloat = 292

    private struct RenderSignature: Equatable {
        let snapshot: EgressSnapshot?
        let isRefreshingWhileNil: Bool
        let aiExpanded: Bool
        let isCheckingAI: Bool
        let aiReport: AIAvailabilityReport?
        let language: AppLanguage
        let launchAtLoginEnabled: Bool
        let launchAtLoginAvailable: Bool
    }

    private let previewBackgroundColor: NSColor?
    private let displayZone = NSView()
    private let dividerView = HairlineDividerView()
    private let actionZone = NSView()
    private weak var copiedToastLabel: NSTextField?
    private var toastResetWorkItem: DispatchWorkItem?
    private var lastSignature: RenderSignature?

    private var onSilentRefresh: (() -> Void)?
    private var onClosePopover: (() -> Void)?
    private var onQuit: (() -> Void)?

    init(previewBackgroundColor: NSColor? = nil) {
        self.previewBackgroundColor = previewBackgroundColor
        super.init(frame: NSRect(x: 0, y: 0, width: Self.panelWidth, height: 168))
        translatesAutoresizingMaskIntoConstraints = false
        setupSkeleton()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError()
    }

    static func make(
        snapshot: EgressSnapshot?,
        isRefreshing: Bool,
        aiExpanded: Bool = false,
        isCheckingAI: Bool = false,
        aiReport: AIAvailabilityReport? = nil,
        language: AppLanguage = .zh,
        launchAtLoginEnabled: Bool,
        launchAtLoginAvailable: Bool,
        previewBackgroundColor: NSColor? = nil,
        onCopyIP: @escaping (String) -> Void = { _ in },
        onOpenIPv6Check: @escaping () -> Void = {},
        onRetry: @escaping () -> Void = {},
        onToggleAI: @escaping () -> Void = {},
        onOpenWebHome: @escaping () -> Void = {},
        onToggleLaunchAtLogin: @escaping () -> Void = {},
        onSilentRefresh: @escaping () -> Void = {},
        onClosePopover: @escaping () -> Void = {},
        onQuit: @escaping () -> Void = {}
    ) -> PopoverContentView {
        let view = PopoverContentView(previewBackgroundColor: previewBackgroundColor)
        view.configure(
            snapshot: snapshot,
            isRefreshing: isRefreshing,
            aiExpanded: aiExpanded,
            isCheckingAI: isCheckingAI,
            aiReport: aiReport,
            language: language,
            launchAtLoginEnabled: launchAtLoginEnabled,
            launchAtLoginAvailable: launchAtLoginAvailable,
            forceRebuild: true,
            onCopyIP: onCopyIP,
            onOpenIPv6Check: onOpenIPv6Check,
            onRetry: onRetry,
            onToggleAI: onToggleAI,
            onOpenWebHome: onOpenWebHome,
            onToggleLaunchAtLogin: onToggleLaunchAtLogin,
            onSilentRefresh: onSilentRefresh,
            onClosePopover: onClosePopover,
            onQuit: onQuit
        )
        view.frame = NSRect(origin: .zero, size: view.fittingPanelSize())
        return view
    }

    private func setupSkeleton() {
        displayZone.translatesAutoresizingMaskIntoConstraints = false
        dividerView.translatesAutoresizingMaskIntoConstraints = false
        actionZone.translatesAutoresizingMaskIntoConstraints = false

        addSubview(displayZone)
        addSubview(dividerView)
        addSubview(actionZone)

        NSLayoutConstraint.activate([
            widthAnchor.constraint(equalToConstant: Self.panelWidth),

            displayZone.topAnchor.constraint(equalTo: topAnchor),
            displayZone.leadingAnchor.constraint(equalTo: leadingAnchor),
            displayZone.trailingAnchor.constraint(equalTo: trailingAnchor),

            dividerView.topAnchor.constraint(equalTo: displayZone.bottomAnchor),
            dividerView.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 14),
            dividerView.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -14),
            dividerView.heightAnchor.constraint(equalToConstant: 1),

            actionZone.topAnchor.constraint(equalTo: dividerView.bottomAnchor),
            actionZone.leadingAnchor.constraint(equalTo: leadingAnchor),
            actionZone.trailingAnchor.constraint(equalTo: trailingAnchor),
            actionZone.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])
    }

    override func draw(_ dirtyRect: NSRect) {
        if let previewBackgroundColor {
            previewBackgroundColor.setFill()
            dirtyRect.fill()
        }
        super.draw(dirtyRect)
    }

    override var acceptsFirstResponder: Bool { true }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if flags == .command, let chars = event.charactersIgnoringModifiers?.lowercased() {
            if chars == "q" {
                onQuit?()
                return true
            }
            if chars == "r" {
                onSilentRefresh?()
                return true
            }
        }
        if event.keyCode == 53 {
            onClosePopover?()
            return true
        }
        return super.performKeyEquivalent(with: event)
    }

    override func cancelOperation(_ sender: Any?) {
        onClosePopover?()
    }

    func fittingPanelSize() -> NSSize {
        layoutSubtreeIfNeeded()
        return NSSize(width: Self.panelWidth, height: ceil(fittingSize.height))
    }

    func configure(
        snapshot: EgressSnapshot?,
        isRefreshing: Bool,
        aiExpanded: Bool,
        isCheckingAI: Bool,
        aiReport: AIAvailabilityReport?,
        language: AppLanguage,
        launchAtLoginEnabled: Bool,
        launchAtLoginAvailable: Bool,
        forceRebuild: Bool,
        onCopyIP: @escaping (String) -> Void,
        onOpenIPv6Check: @escaping () -> Void,
        onRetry: @escaping () -> Void,
        onToggleAI: @escaping () -> Void,
        onOpenWebHome: @escaping () -> Void,
        onToggleLaunchAtLogin: @escaping () -> Void,
        onSilentRefresh: @escaping () -> Void,
        onClosePopover: @escaping () -> Void,
        onQuit: @escaping () -> Void
    ) {
        self.onSilentRefresh = onSilentRefresh
        self.onClosePopover = onClosePopover
        self.onQuit = onQuit

        let sig = RenderSignature(
            snapshot: snapshot,
            isRefreshingWhileNil: snapshot == nil && isRefreshing,
            aiExpanded: aiExpanded,
            isCheckingAI: isCheckingAI,
            aiReport: aiReport,
            language: language,
            launchAtLoginEnabled: launchAtLoginEnabled,
            launchAtLoginAvailable: launchAtLoginAvailable
        )
        guard forceRebuild || sig != lastSignature else { return }
        lastSignature = sig

        rebuildDisplayZone(
            snapshot: snapshot,
            isRefreshing: isRefreshing,
            language: language,
            onCopyIP: onCopyIP,
            onOpenIPv6Check: onOpenIPv6Check,
            onRetry: onRetry
        )
        rebuildActionZone(
            aiExpanded: aiExpanded,
            isCheckingAI: isCheckingAI,
            aiReport: aiReport,
            language: language,
            launchAtLoginEnabled: launchAtLoginEnabled,
            launchAtLoginAvailable: launchAtLoginAvailable,
            onToggleAI: onToggleAI,
            onOpenWebHome: onOpenWebHome,
            onToggleLaunchAtLogin: onToggleLaunchAtLogin,
            onQuit: onQuit
        )
    }

    private func rebuildDisplayZone(
        snapshot: EgressSnapshot?,
        isRefreshing: Bool,
        language: AppLanguage,
        onCopyIP: @escaping (String) -> Void,
        onOpenIPv6Check: @escaping () -> Void,
        onRetry: @escaping () -> Void
    ) {
        toastResetWorkItem?.cancel()
        toastResetWorkItem = nil
        copiedToastLabel = nil
        displayZone.subviews.forEach { $0.removeFromSuperview() }

        let primary = snapshot?.activeV4 ?? snapshot?.directV6

        guard let primary else {
            let loadingTitle = language == .en ? "Checking exit IP…" : "正在检测当前出口…"
            let offlineTitle = language == .en ? "Unable to reach DetectRadar" : "无法连接到 DetectRadar"
            let offlineFallback = language == .en ? "Check your network connection" : "请检查网络连接"
            let titleField = makeLabel(
                snapshot == nil && isRefreshing ? loadingTitle : offlineTitle,
                font: .systemFont(ofSize: 13, weight: .semibold),
                color: snapshot == nil && isRefreshing ? .secondaryLabelColor : .labelColor
            )
            let subtitleField = makeLabel(
                snapshot == nil && isRefreshing ? "DetectRadar" : (snapshot?.errorMessage ?? offlineFallback),
                font: .systemFont(ofSize: 11.5, weight: .regular),
                color: snapshot == nil && isRefreshing ? .tertiaryLabelColor : .secondaryLabelColor
            )
            displayZone.addSubview(titleField)
            displayZone.addSubview(subtitleField)

            var constraints = [
                titleField.topAnchor.constraint(equalTo: displayZone.topAnchor, constant: 13),
                titleField.leadingAnchor.constraint(equalTo: displayZone.leadingAnchor, constant: 14),
                subtitleField.topAnchor.constraint(equalTo: titleField.bottomAnchor, constant: 5),
                subtitleField.leadingAnchor.constraint(equalTo: displayZone.leadingAnchor, constant: 14),
                subtitleField.trailingAnchor.constraint(lessThanOrEqualTo: displayZone.trailingAnchor, constant: -14),
                subtitleField.bottomAnchor.constraint(equalTo: displayZone.bottomAnchor, constant: -12),
            ]

            if !(snapshot == nil && isRefreshing) {
                let retryButton = RetryPillButton(title: language == .en ? "Retry" : "重试", onAction: onRetry)
                displayZone.addSubview(retryButton)
                constraints.append(contentsOf: [
                    retryButton.trailingAnchor.constraint(equalTo: displayZone.trailingAnchor, constant: -14),
                    retryButton.centerYAnchor.constraint(equalTo: titleField.centerYAnchor),
                    titleField.trailingAnchor.constraint(lessThanOrEqualTo: retryButton.leadingAnchor, constant: -8),
                ])
            } else {
                constraints.append(
                    titleField.trailingAnchor.constraint(lessThanOrEqualTo: displayZone.trailingAnchor, constant: -14)
                )
            }
            NSLayoutConstraint.activate(constraints)
            return
        }

        let countryField = makeLabel(
            IPMasker.countryBadgeLine(for: primary, language: language),
            font: .systemFont(ofSize: 13.5, weight: .semibold),
            color: .labelColor
        )
        if language == .en {
            countryField.toolTip = IPMasker.regionDisplayName(for: primary, language: language)
        }
        countryField.setContentHuggingPriority(.required, for: .horizontal)
        countryField.setContentCompressionResistancePriority(.defaultHigh, for: .horizontal)

        let usageBadge = UsageBadgeView(intel: primary, language: language)
        let isIPv6Primary = primary.ip.contains(":")
        let ipButton = IPCopyButton(ip: primary.ip, truncatesMiddle: isIPv6Primary, language: language) { [weak self] in
            onCopyIP(primary.ip)
            self?.flashCopiedToast()
        }

        let providerField = makeLabel(
            IPMasker.providerDetailLine(for: primary, language: language),
            font: .systemFont(ofSize: 11.5, weight: .regular),
            color: .secondaryLabelColor
        )
        providerField.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let toastField = makeLabel(
            language == .en ? "✓ Copied" : "✓ 已复制",
            font: .systemFont(ofSize: 11, weight: .medium),
            color: .systemGreen
        )
        toastField.alphaValue = 0
        toastField.setContentHuggingPriority(.required, for: .horizontal)
        toastField.setContentCompressionResistancePriority(.required, for: .horizontal)
        copiedToastLabel = toastField

        displayZone.addSubview(countryField)
        displayZone.addSubview(usageBadge)
        displayZone.addSubview(ipButton)
        displayZone.addSubview(providerField)
        displayZone.addSubview(toastField)

        var constraints: [NSLayoutConstraint] = [
            countryField.topAnchor.constraint(equalTo: displayZone.topAnchor, constant: 13),
            countryField.leadingAnchor.constraint(equalTo: displayZone.leadingAnchor, constant: 14),
            countryField.trailingAnchor.constraint(lessThanOrEqualTo: usageBadge.leadingAnchor, constant: -8),

            usageBadge.trailingAnchor.constraint(equalTo: displayZone.trailingAnchor, constant: -14),
            usageBadge.centerYAnchor.constraint(equalTo: countryField.centerYAnchor),

            ipButton.topAnchor.constraint(equalTo: countryField.bottomAnchor, constant: 5),
            ipButton.leadingAnchor.constraint(equalTo: displayZone.leadingAnchor, constant: 10),
            ipButton.trailingAnchor.constraint(lessThanOrEqualTo: toastField.leadingAnchor, constant: -8),

            toastField.trailingAnchor.constraint(equalTo: displayZone.trailingAnchor, constant: -14),
            toastField.centerYAnchor.constraint(equalTo: ipButton.centerYAnchor),

            providerField.topAnchor.constraint(equalTo: ipButton.bottomAnchor, constant: 4),
            providerField.leadingAnchor.constraint(equalTo: displayZone.leadingAnchor, constant: 14),
            providerField.trailingAnchor.constraint(lessThanOrEqualTo: displayZone.trailingAnchor, constant: -14),
        ]

        var prevRowBottom: NSLayoutYAxisAnchor = providerField.bottomAnchor
        if let privacyNote = IPMasker.privacyNote(for: primary, language: language) {
            let noteColor: NSColor = privacyNote.isFlagged
                ? NSColor(name: nil) { appearance in
                    let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                    return isDark
                        ? NSColor(srgbRed: 0.98, green: 0.72, blue: 0.30, alpha: 1.0)
                        : NSColor(srgbRed: 0.74, green: 0.41, blue: 0.04, alpha: 1.0)
                }
                : .secondaryLabelColor
            let privacyField = makeLabel(
                privacyNote.displayLine,
                font: .systemFont(ofSize: 11, weight: .regular),
                color: noteColor
            )
            displayZone.addSubview(privacyField)
            constraints.append(contentsOf: [
                privacyField.topAnchor.constraint(equalTo: prevRowBottom, constant: 3),
                privacyField.leadingAnchor.constraint(equalTo: displayZone.leadingAnchor, constant: 14),
                privacyField.trailingAnchor.constraint(lessThanOrEqualTo: displayZone.trailingAnchor, constant: -14),
            ])
            prevRowBottom = privacyField.bottomAnchor
        }

        let routeState = snapshot?.localRoute ?? .direct
        let routeField = makeLabel(
            routeState.displayLine(language: language),
            font: .systemFont(ofSize: 11, weight: .regular),
            color: .tertiaryLabelColor
        )
        routeField.toolTip = routeState.tooltip(language: language)
        routeField.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        displayZone.addSubview(routeField)

        constraints.append(contentsOf: [
            routeField.topAnchor.constraint(equalTo: prevRowBottom, constant: 3),
            routeField.leadingAnchor.constraint(equalTo: displayZone.leadingAnchor, constant: 14),
            routeField.trailingAnchor.constraint(lessThanOrEqualTo: displayZone.trailingAnchor, constant: -14),
        ])

        if let snap = snapshot, case .leaked(let carrier, _) = snap.ipv6Leak {
            let leakRow = IPv6LeakRowView(carrier: carrier, language: language, onAction: onOpenIPv6Check)
            displayZone.addSubview(leakRow)
            constraints.append(contentsOf: [
                leakRow.topAnchor.constraint(equalTo: routeField.bottomAnchor, constant: 6),
                leakRow.leadingAnchor.constraint(equalTo: displayZone.leadingAnchor, constant: 6),
                leakRow.trailingAnchor.constraint(equalTo: displayZone.trailingAnchor, constant: -6),
                leakRow.bottomAnchor.constraint(equalTo: displayZone.bottomAnchor, constant: -6),
            ])
        } else {
            constraints.append(
                routeField.bottomAnchor.constraint(equalTo: displayZone.bottomAnchor, constant: -11)
            )
        }

        NSLayoutConstraint.activate(constraints)
    }

    private func rebuildActionZone(
        aiExpanded: Bool,
        isCheckingAI: Bool,
        aiReport: AIAvailabilityReport?,
        language: AppLanguage,
        launchAtLoginEnabled: Bool,
        launchAtLoginAvailable: Bool,
        onToggleAI: @escaping () -> Void,
        onOpenWebHome: @escaping () -> Void,
        onToggleLaunchAtLogin: @escaping () -> Void,
        onQuit: @escaping () -> Void
    ) {
        actionZone.subviews.forEach { $0.removeFromSuperview() }

        let aiRow = PopoverActionRow(
            title: language == .en ? "AI Connectivity" : "AI 连通性",
            shortcut: aiExpanded ? (isCheckingAI ? (language == .en ? "Checking…" : "检测中…") : "▾") : "▸",
            isEnabled: true,
            onAction: onToggleAI
        )
        aiRow.toolTip = language == .en
            ? "Checks if desktop apps, CLI tools, and APIs can reach Claude, OpenAI, and Gemini.\nExcludes web captchas and account risk checks. Press ⌘R to refresh."
            : "检测桌面端、CLI 工具与 API 能否连通 Claude、OpenAI、Gemini\n不包含网页人机验证与账号风控；按 ⌘R 可刷新"

        let webRow = PopoverActionRow(
            title: language == .en ? "Full Web Check" : "网页完整检测",
            shortcut: nil,
            isEnabled: true,
            onAction: onOpenWebHome
        )

        let loginRow = PopoverToggleRow(
            title: language == .en ? "Launch at Login" : "开机自启",
            isOn: launchAtLoginEnabled,
            isEnabled: launchAtLoginAvailable,
            onToggle: onToggleLaunchAtLogin
        )
        if !launchAtLoginAvailable {
            loginRow.toolTip = language == .en ? "Run from DetectRadarBar.app to enable Launch at Login" : "需以 DetectRadarBar.app 运行后支持开机自启"
        }

        let quitRow = PopoverActionRow(
            title: language == .en ? "Quit" : "退出",
            shortcut: "⌘Q",
            isEnabled: true,
            onAction: onQuit
        )

        var constraints: [NSLayoutConstraint] = []
        actionZone.addSubview(aiRow)
        constraints.append(contentsOf: [
            aiRow.topAnchor.constraint(equalTo: actionZone.topAnchor, constant: 6),
            aiRow.leadingAnchor.constraint(equalTo: actionZone.leadingAnchor, constant: 6),
            aiRow.trailingAnchor.constraint(equalTo: actionZone.trailingAnchor, constant: -6),
        ])
        var prevBottom: NSLayoutYAxisAnchor = aiRow.bottomAnchor

        if aiExpanded {
            if let report = aiReport {
                let summaries = report.serviceSummaries(language: language)
                for (idx, item) in summaries.enumerated() {
                    let row = AIServiceRowView(item: item, language: language)
                    actionZone.addSubview(row)
                    constraints.append(contentsOf: [
                        row.topAnchor.constraint(equalTo: prevBottom, constant: idx == 0 ? 3 : 1),
                        row.leadingAnchor.constraint(equalTo: actionZone.leadingAnchor, constant: 20),
                        row.trailingAnchor.constraint(equalTo: actionZone.trailingAnchor, constant: -14),
                    ])
                    prevBottom = row.bottomAnchor
                }
            } else {
                let loadingField = makeLabel(
                    isCheckingAI
                        ? (language == .en ? "Checking…" : "正在检测…")
                        : (language == .en ? "No data" : "暂无结果"),
                    font: .systemFont(ofSize: 11.5, weight: .regular),
                    color: .tertiaryLabelColor
                )
                actionZone.addSubview(loadingField)
                constraints.append(contentsOf: [
                    loadingField.topAnchor.constraint(equalTo: prevBottom, constant: 4),
                    loadingField.leadingAnchor.constraint(equalTo: actionZone.leadingAnchor, constant: 20),
                    loadingField.trailingAnchor.constraint(lessThanOrEqualTo: actionZone.trailingAnchor, constant: -14),
                ])
                prevBottom = loadingField.bottomAnchor
            }
        }

        let tailRows: [NSView] = [webRow, loginRow, quitRow]
        for (idx, row) in tailRows.enumerated() {
            actionZone.addSubview(row)
            let gap: CGFloat = idx == 0 ? (aiExpanded ? 6 : 2) : 2
            constraints.append(contentsOf: [
                row.topAnchor.constraint(equalTo: prevBottom, constant: gap),
                row.leadingAnchor.constraint(equalTo: actionZone.leadingAnchor, constant: 6),
                row.trailingAnchor.constraint(equalTo: actionZone.trailingAnchor, constant: -6),
            ])
            prevBottom = row.bottomAnchor
        }
        constraints.append(prevBottom.constraint(equalTo: actionZone.bottomAnchor, constant: -6))
        NSLayoutConstraint.activate(constraints)
    }

    private func flashCopiedToast() {
        toastResetWorkItem?.cancel()
        copiedToastLabel?.alphaValue = 1

        let item = DispatchWorkItem { [weak self] in
            NSAnimationContext.runAnimationGroup { ctx in
                ctx.duration = 0.2
                self?.copiedToastLabel?.animator().alphaValue = 0
            }
        }
        toastResetWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4, execute: item)
    }

    private func makeLabel(_ text: String, font: NSFont, color: NSColor) -> NSTextField {
        let field = NSTextField(labelWithString: text)
        field.font = font
        field.textColor = color
        field.lineBreakMode = .byTruncatingTail
        field.translatesAutoresizingMaskIntoConstraints = false
        return field
    }
}

private final class HairlineDividerView: NSView {
    override func draw(_ dirtyRect: NSRect) {
        NSColor.labelColor.withAlphaComponent(0.11).setFill()
        bounds.fill()
    }
}

@MainActor
private final class UsageBadgeView: NSView {
    private let textField = NSTextField(labelWithString: "")
    private let fillColor: NSColor

    init(intel: IPIntel, language: AppLanguage) {
        let kind = IPMasker.usageKind(for: intel)
        let label = IPMasker.usageBadgeLabel(for: intel, language: language)
        let textColor: NSColor
        switch kind {
        case .isp:
            self.fillColor = NSColor.systemGreen.withAlphaComponent(0.14)
            textColor = NSColor(name: nil) { appearance in
                let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                return isDark
                    ? NSColor(srgbRed: 0.45, green: 0.88, blue: 0.56, alpha: 1.0)
                    : NSColor(srgbRed: 0.11, green: 0.52, blue: 0.24, alpha: 1.0)
            }
        case .caution:
            self.fillColor = NSColor.systemOrange.withAlphaComponent(0.15)
            textColor = NSColor(name: nil) { appearance in
                let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                return isDark
                    ? NSColor(srgbRed: 0.98, green: 0.72, blue: 0.30, alpha: 1.0)
                    : NSColor(srgbRed: 0.74, green: 0.41, blue: 0.04, alpha: 1.0)
            }
        case .hosting:
            self.fillColor = NSColor(name: nil) { appearance in
                let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                return isDark
                    ? NSColor.white.withAlphaComponent(0.11)
                    : NSColor.black.withAlphaComponent(0.07)
            }
            textColor = .secondaryLabelColor
        case .unknown:
            self.fillColor = NSColor.labelColor.withAlphaComponent(0.06)
            textColor = .tertiaryLabelColor
        }

        super.init(frame: .zero)
        translatesAutoresizingMaskIntoConstraints = false
        setContentHuggingPriority(.required, for: .horizontal)
        setContentCompressionResistancePriority(.required, for: .horizontal)

        textField.stringValue = label
        textField.font = .systemFont(ofSize: 11, weight: .medium)
        textField.textColor = textColor
        textField.alignment = .center
        textField.setContentHuggingPriority(.required, for: .horizontal)
        textField.setContentCompressionResistancePriority(.required, for: .horizontal)
        textField.translatesAutoresizingMaskIntoConstraints = false
        addSubview(textField)

        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: 20),
            textField.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 7),
            textField.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -7),
            textField.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError()
    }

    override func draw(_ dirtyRect: NSRect) {
        effectiveAppearance.performAsCurrentDrawingAppearance {
            let path = NSBezierPath(roundedRect: bounds, xRadius: 5, yRadius: 5)
            fillColor.setFill()
            path.fill()
        }
    }
}

@MainActor
private final class SymbolIconView: NSView {
    private var symbolImage: NSImage?
    var tintColor: NSColor {
        didSet { needsDisplay = true }
    }

    init(symbolName: String, pointSize: CGFloat, weight: NSFont.Weight, tintColor: NSColor) {
        self.tintColor = tintColor
        super.init(frame: .zero)
        translatesAutoresizingMaskIntoConstraints = false
        setSymbol(symbolName, pointSize: pointSize, weight: weight)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError()
    }

    func setSymbol(_ name: String, pointSize: CGFloat, weight: NSFont.Weight) {
        let cfg = NSImage.SymbolConfiguration(pointSize: pointSize, weight: weight)
        symbolImage = NSImage(systemSymbolName: name, accessibilityDescription: nil)?
            .withSymbolConfiguration(cfg)
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let symbolImage, let ctx = NSGraphicsContext.current?.cgContext else { return }
        let imgSize = symbolImage.size
        guard imgSize.width > 0, imgSize.height > 0 else { return }

        let scale = min(bounds.width / imgSize.width, bounds.height / imgSize.height, 1.0)
        let drawW = imgSize.width * scale
        let drawH = imgSize.height * scale
        let originX = ((bounds.width - drawW) * 0.5 * 2.0).rounded() * 0.5
        let originY = ((bounds.height - drawH) * 0.5 * 2.0).rounded() * 0.5
        let drawRect = NSRect(x: originX, y: originY, width: drawW, height: drawH)

        effectiveAppearance.performAsCurrentDrawingAppearance {
            NSGraphicsContext.saveGraphicsState()
            ctx.beginTransparencyLayer(auxiliaryInfo: nil)
            symbolImage.draw(in: drawRect, from: .zero, operation: .sourceOver, fraction: 1.0)
            tintColor.setFill()
            drawRect.fill(using: .sourceIn)
            ctx.endTransparencyLayer()
            NSGraphicsContext.restoreGraphicsState()
        }
    }
}

@MainActor
private final class IPCopyButton: NSView {
    private let ipField = NSTextField(labelWithString: "")
    private let iconView: SymbolIconView
    private var tracking: NSTrackingArea?
    private var isHovered = false
    private var resetIconWorkItem: DispatchWorkItem?
    private let onCopy: () -> Void

    init(ip: String, truncatesMiddle: Bool, language: AppLanguage, onCopy: @escaping () -> Void) {
        self.onCopy = onCopy
        self.iconView = SymbolIconView(symbolName: "doc.on.doc", pointSize: 10.5, weight: .medium, tintColor: .tertiaryLabelColor)
        super.init(frame: .zero)
        translatesAutoresizingMaskIntoConstraints = false
        toolTip = language == .en ? "Click to copy IP" : "点击复制 IP"

        ipField.stringValue = ip
        ipField.font = .monospacedSystemFont(ofSize: 12, weight: .medium)
        ipField.textColor = .labelColor
        ipField.lineBreakMode = truncatesMiddle ? .byTruncatingMiddle : .byClipping
        ipField.setContentHuggingPriority(.required, for: .horizontal)
        ipField.setContentCompressionResistancePriority(truncatesMiddle ? .defaultLow : .required, for: .horizontal)
        ipField.translatesAutoresizingMaskIntoConstraints = false

        addSubview(ipField)
        addSubview(iconView)

        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: 21),

            ipField.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 4),
            ipField.centerYAnchor.constraint(equalTo: centerYAnchor),

            iconView.leadingAnchor.constraint(equalTo: ipField.trailingAnchor, constant: 4),
            iconView.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -4),
            iconView.centerYAnchor.constraint(equalTo: centerYAnchor),
            iconView.widthAnchor.constraint(equalToConstant: 14),
            iconView.heightAnchor.constraint(equalToConstant: 14),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError()
    }

    override func draw(_ dirtyRect: NSRect) {
        if isHovered {
            NSColor.labelColor.withAlphaComponent(0.08).setFill()
            NSBezierPath(roundedRect: bounds, xRadius: 5, yRadius: 5).fill()
        }
    }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: .pointingHand)
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        tracking = area
    }

    override func mouseEntered(with event: NSEvent) {
        isHovered = true
        if resetIconWorkItem == nil {
            iconView.tintColor = .secondaryLabelColor
        }
        needsDisplay = true
    }

    override func mouseExited(with event: NSEvent) {
        isHovered = false
        if resetIconWorkItem == nil {
            iconView.tintColor = .tertiaryLabelColor
        }
        needsDisplay = true
    }

    override func mouseUp(with event: NSEvent) {
        guard bounds.contains(convert(event.locationInWindow, from: nil)) else { return }
        onCopy()
        showCopiedFeedback()
    }

    private func showCopiedFeedback() {
        resetIconWorkItem?.cancel()
        setCopyIcon(copied: true)

        let item = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.resetIconWorkItem = nil
            self.setCopyIcon(copied: false)
        }
        resetIconWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4, execute: item)
    }

    private func setCopyIcon(copied: Bool) {
        iconView.setSymbol(
            copied ? "checkmark" : "doc.on.doc",
            pointSize: 10.5,
            weight: copied ? .semibold : .medium
        )
        iconView.tintColor = copied
            ? .systemGreen
            : (isHovered ? .secondaryLabelColor : .tertiaryLabelColor)
    }
}

@MainActor
private class HoverableRowView: NSView {
    private var tracking: NSTrackingArea?
    var isHovered = false {
        didSet { needsDisplay = true }
    }
    let rowEnabled: Bool

    init(isEnabled: Bool = true) {
        self.rowEnabled = isEnabled
        super.init(frame: .zero)
        translatesAutoresizingMaskIntoConstraints = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError()
    }

    override func draw(_ dirtyRect: NSRect) {
        if rowEnabled && isHovered {
            let r: CGFloat = MenuBarPanel.cornerRadius - 6
            NSColor.labelColor.withAlphaComponent(0.08).setFill()
            NSBezierPath(roundedRect: bounds, xRadius: r, yRadius: r).fill()
        }
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        tracking = area
    }

    override func mouseEntered(with event: NSEvent) {
        guard rowEnabled else { return }
        isHovered = true
    }

    override func mouseExited(with event: NSEvent) {
        guard isHovered else { return }
        isHovered = false
    }
}

@MainActor
private final class IPv6LeakRowView: HoverableRowView {
    private let onAction: () -> Void

    init(carrier: String, language: AppLanguage, onAction: @escaping () -> Void) {
        self.onAction = onAction
        super.init(isEnabled: true)
        toolTip = language == .en ? "Click to open the IPv6 leak test in your browser" : "点击在浏览器中打开 IPv6 泄露检测页查看详情"

        let warnIcon = SymbolIconView(
            symbolName: "exclamationmark.triangle.fill",
            pointSize: 11.5,
            weight: .medium,
            tintColor: .systemOrange
        )

        let textField = NSTextField(
            labelWithString: language == .en ? "IPv6 Leak (\(carrier))" : "IPv6 泄露 (\(carrier))"
        )
        textField.font = .systemFont(ofSize: 12, weight: .medium)
        textField.textColor = .labelColor
        textField.lineBreakMode = .byTruncatingTail
        textField.translatesAutoresizingMaskIntoConstraints = false

        let inspectLabel = NSTextField(labelWithString: language == .en ? "Inspect" : "排查")
        inspectLabel.font = .systemFont(ofSize: 11.5, weight: .regular)
        inspectLabel.textColor = .secondaryLabelColor
        inspectLabel.setContentHuggingPriority(.required, for: .horizontal)
        inspectLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
        inspectLabel.translatesAutoresizingMaskIntoConstraints = false

        let chevronIcon = SymbolIconView(
            symbolName: "chevron.right",
            pointSize: 9.5,
            weight: .semibold,
            tintColor: .tertiaryLabelColor
        )

        addSubview(warnIcon)
        addSubview(textField)
        addSubview(inspectLabel)
        addSubview(chevronIcon)

        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: 26),

            warnIcon.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 8),
            warnIcon.centerYAnchor.constraint(equalTo: centerYAnchor),
            warnIcon.widthAnchor.constraint(equalToConstant: 14),
            warnIcon.heightAnchor.constraint(equalToConstant: 14),

            textField.leadingAnchor.constraint(equalTo: warnIcon.trailingAnchor, constant: 6),
            textField.centerYAnchor.constraint(equalTo: centerYAnchor),
            textField.trailingAnchor.constraint(lessThanOrEqualTo: inspectLabel.leadingAnchor, constant: -8),

            chevronIcon.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
            chevronIcon.centerYAnchor.constraint(equalTo: centerYAnchor),
            chevronIcon.widthAnchor.constraint(equalToConstant: 8),
            chevronIcon.heightAnchor.constraint(equalToConstant: 11),

            inspectLabel.trailingAnchor.constraint(equalTo: chevronIcon.leadingAnchor, constant: -3),
            inspectLabel.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: .pointingHand)
    }

    override func mouseUp(with event: NSEvent) {
        guard bounds.contains(convert(event.locationInWindow, from: nil)) else { return }
        isHovered = false
        onAction()
    }
}

@MainActor
private final class AIServiceRowView: NSView {
    init(item: AIServiceSummary, language: AppLanguage) {
        super.init(frame: .zero)
        translatesAutoresizingMaskIntoConstraints = false
        toolTip = item.tooltip

        let nameField = NSTextField(labelWithString: item.name)
        nameField.font = .systemFont(ofSize: 12, weight: .regular)
        nameField.textColor = .labelColor
        nameField.lineBreakMode = .byTruncatingTail
        nameField.translatesAutoresizingMaskIntoConstraints = false

        let isAvailable = item.status == .available
        let isPartial = item.isPartialAvailable
        let statusField = NSTextField(labelWithString: item.statusText(language: language))
        statusField.font = .systemFont(ofSize: 11.5, weight: .regular)
        if isAvailable {
            statusField.textColor = .secondaryLabelColor
        } else if isPartial {
            statusField.textColor = NSColor.systemOrange.withAlphaComponent(0.9)
        } else {
            statusField.textColor = NSColor.systemRed.withAlphaComponent(0.85)
        }
        statusField.setContentHuggingPriority(.required, for: .horizontal)
        statusField.setContentCompressionResistancePriority(.required, for: .horizontal)
        statusField.translatesAutoresizingMaskIntoConstraints = false

        addSubview(nameField)
        addSubview(statusField)

        var constraints: [NSLayoutConstraint] = [
            heightAnchor.constraint(equalToConstant: 21),
            nameField.leadingAnchor.constraint(equalTo: leadingAnchor),
            nameField.centerYAnchor.constraint(equalTo: centerYAnchor),
            statusField.centerYAnchor.constraint(equalTo: centerYAnchor),
            nameField.trailingAnchor.constraint(lessThanOrEqualTo: statusField.leadingAnchor, constant: -8),
        ]

        if (isAvailable || isPartial), item.latencyMS > 0 {
            let latField = NSTextField(labelWithString: AIAvailabilityClient.formatLatency(item.latencyMS))
            latField.font = .monospacedDigitSystemFont(ofSize: 11, weight: .regular)
            latField.textColor = .tertiaryLabelColor
            latField.alignment = .right
            latField.setContentHuggingPriority(.required, for: .horizontal)
            latField.setContentCompressionResistancePriority(.required, for: .horizontal)
            latField.translatesAutoresizingMaskIntoConstraints = false
            addSubview(latField)
            constraints.append(contentsOf: [
                latField.trailingAnchor.constraint(equalTo: trailingAnchor),
                latField.centerYAnchor.constraint(equalTo: centerYAnchor),
                statusField.trailingAnchor.constraint(equalTo: latField.leadingAnchor, constant: -6),
            ])
        } else {
            constraints.append(statusField.trailingAnchor.constraint(equalTo: trailingAnchor))
        }

        NSLayoutConstraint.activate(constraints)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError()
    }
}

@MainActor
private final class RetryPillButton: NSView {
    private var tracking: NSTrackingArea?
    private var isHovered = false
    private let onAction: () -> Void

    init(title: String, onAction: @escaping () -> Void) {
        self.onAction = onAction
        super.init(frame: .zero)
        translatesAutoresizingMaskIntoConstraints = false
        setContentHuggingPriority(.required, for: .horizontal)
        setContentCompressionResistancePriority(.required, for: .horizontal)

        let label = NSTextField(labelWithString: title)
        label.font = .systemFont(ofSize: 11, weight: .medium)
        label.textColor = .labelColor
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)

        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: 21),
            label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 8),
            label.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
            label.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError()
    }

    override func draw(_ dirtyRect: NSRect) {
        let path = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.25, dy: 0.25), xRadius: 5, yRadius: 5)
        NSColor.labelColor.withAlphaComponent(isHovered ? 0.14 : 0.08).setFill()
        path.fill()
        NSColor.labelColor.withAlphaComponent(0.12).setStroke()
        path.lineWidth = 0.5
        path.stroke()
    }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: .pointingHand)
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        tracking = area
    }

    override func mouseEntered(with event: NSEvent) {
        isHovered = true
        needsDisplay = true
    }

    override func mouseExited(with event: NSEvent) {
        isHovered = false
        needsDisplay = true
    }

    override func mouseUp(with event: NSEvent) {
        guard bounds.contains(convert(event.locationInWindow, from: nil)) else { return }
        onAction()
    }
}

@MainActor
private final class PopoverActionRow: HoverableRowView {
    private let onAction: () -> Void

    init(
        title: String,
        shortcut: String?,
        isEnabled: Bool,
        onAction: @escaping () -> Void
    ) {
        self.onAction = onAction
        super.init(isEnabled: isEnabled)

        let titleField = NSTextField(labelWithString: title)
        titleField.font = .systemFont(ofSize: 13, weight: .regular)
        titleField.textColor = isEnabled ? .labelColor : .tertiaryLabelColor
        titleField.lineBreakMode = .byTruncatingTail
        titleField.translatesAutoresizingMaskIntoConstraints = false

        addSubview(titleField)

        var constraints = [
            heightAnchor.constraint(equalToConstant: 28),
            titleField.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 8),
            titleField.centerYAnchor.constraint(equalTo: centerYAnchor),
        ]

        if let shortcut {
            let shortcutField = NSTextField(labelWithString: shortcut)
            shortcutField.font = .systemFont(ofSize: 11.5, weight: .regular)
            shortcutField.textColor = .tertiaryLabelColor
            shortcutField.setContentHuggingPriority(.required, for: .horizontal)
            shortcutField.setContentCompressionResistancePriority(.required, for: .horizontal)
            shortcutField.translatesAutoresizingMaskIntoConstraints = false
            addSubview(shortcutField)
            constraints.append(contentsOf: [
                shortcutField.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
                shortcutField.centerYAnchor.constraint(equalTo: centerYAnchor),
                titleField.trailingAnchor.constraint(lessThanOrEqualTo: shortcutField.leadingAnchor, constant: -8),
            ])
        } else {
            constraints.append(
                titleField.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -8)
            )
        }

        NSLayoutConstraint.activate(constraints)
    }

    override func mouseUp(with event: NSEvent) {
        guard rowEnabled else { return }
        guard bounds.contains(convert(event.locationInWindow, from: nil)) else { return }
        isHovered = false
        onAction()
    }
}

@MainActor
private final class MiniToggleSwitchView: NSView {
    var isOn: Bool {
        didSet { needsDisplay = true }
    }
    var isEnabled: Bool {
        didSet { needsDisplay = true }
    }

    init(isOn: Bool, isEnabled: Bool) {
        self.isOn = isOn
        self.isEnabled = isEnabled
        super.init(frame: NSRect(x: 0, y: 0, width: 28, height: 16))
        translatesAutoresizingMaskIntoConstraints = false
        setContentHuggingPriority(.required, for: .horizontal)
        setContentCompressionResistancePriority(.required, for: .horizontal)
        NSLayoutConstraint.activate([
            widthAnchor.constraint(equalToConstant: 28),
            heightAnchor.constraint(equalToConstant: 16),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError()
    }

    override func draw(_ dirtyRect: NSRect) {
        effectiveAppearance.performAsCurrentDrawingAppearance {
            let isDark = effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            let trackPath = NSBezierPath(roundedRect: bounds, xRadius: 8, yRadius: 8)
            let trackColor: NSColor
            if isOn {
                trackColor = NSColor.controlAccentColor.withAlphaComponent(isEnabled ? 1.0 : 0.45)
            } else {
                let offBase = isDark ? NSColor.white.withAlphaComponent(0.20) : NSColor.black.withAlphaComponent(0.16)
                trackColor = offBase.withAlphaComponent(isEnabled ? (isDark ? 0.20 : 0.16) : 0.08)
            }
            trackColor.setFill()
            trackPath.fill()

            let knobX: CGFloat = isOn ? 14 : 2
            let knobRect = NSRect(x: knobX, y: 2, width: 12, height: 12)
            let shadow = NSShadow()
            shadow.shadowBlurRadius = 2.0
            shadow.shadowOffset = NSSize(width: 0, height: -0.5)
            shadow.shadowColor = NSColor(white: 0, alpha: 0.22)
            shadow.set()

            NSColor.white.withAlphaComponent(isEnabled ? 0.98 : 0.72).setFill()
            NSBezierPath(ovalIn: knobRect).fill()
            NSShadow().set()
        }
    }
}

@MainActor
private final class PopoverToggleRow: HoverableRowView {
    private let switchView: MiniToggleSwitchView
    private let onToggle: () -> Void

    init(
        title: String,
        isOn: Bool,
        isEnabled: Bool,
        onToggle: @escaping () -> Void
    ) {
        self.switchView = MiniToggleSwitchView(isOn: isOn, isEnabled: isEnabled)
        self.onToggle = onToggle
        super.init(isEnabled: isEnabled)

        let titleField = NSTextField(labelWithString: title)
        titleField.font = .systemFont(ofSize: 13, weight: .regular)
        titleField.textColor = isEnabled ? .labelColor : .tertiaryLabelColor
        titleField.lineBreakMode = .byTruncatingTail
        titleField.translatesAutoresizingMaskIntoConstraints = false

        addSubview(titleField)
        addSubview(switchView)

        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: 28),

            titleField.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 8),
            titleField.centerYAnchor.constraint(equalTo: centerYAnchor),
            titleField.trailingAnchor.constraint(lessThanOrEqualTo: switchView.leadingAnchor, constant: -8),

            switchView.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
            switchView.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    override func mouseUp(with event: NSEvent) {
        guard rowEnabled else { return }
        guard bounds.contains(convert(event.locationInWindow, from: nil)) else { return }
        switchView.isOn.toggle()
        isHovered = false
        onToggle()
    }
}
