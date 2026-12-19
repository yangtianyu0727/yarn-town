declare namespace VibeHubSDK {
  interface User {
    id: string;
    name: string | null;
    image: string | null;
  }

  interface SetOptions {
    /** 生存时间（秒）；0 表示永久。room 数据默认 86400 秒。 */
    ttl?: number;
  }

  interface DataStore {
    set<T>(key: string, value: T, options?: SetOptions): Promise<{ ok: true }>;
    set<T>(
      key: string,
      value: T,
      namespace: string,
      options?: SetOptions,
    ): Promise<{ ok: true }>;
    get<T>(key: string, namespace?: string): Promise<T | null>;
    get<T>(keys: string[], namespace?: string): Promise<Record<string, T>>;
    all<T>(namespace?: string): Promise<Record<string, T>>;
    remove(key: string, namespace?: string): Promise<{ ok: true }>;
  }

  type PeerEvent =
    | { type: "join" | "leave" | "connecting" | "reconnecting"; id: string }
    | { type: "relay"; id: string; active: boolean }
    | { type: "error"; reason: string; detail: string };

  interface PeerInfo {
    id: string;
    open: boolean;
    latency: number;
    /** 最近一次端到端 RTT 抖动的平滑值（毫秒）。无样本时为 0。 */
    jitter: number;
    relay: boolean;
    /** 此连接的低延迟、不可靠 DataChannel 是否已打开。 */
    realtime: boolean;
    reconnecting: boolean;
    role?: "primary" | "warm" | "candidate";
    score?: number;
    connectionState?: RTCPeerConnectionState | null;
    iceConnectionState?: RTCIceConnectionState | null;
  }

  interface PeerPath {
    path: "direct" | "relay" | "unavailable";
    direct: boolean;
    commonRelayIds: string[];
  }

  interface CandidateDiagnostics {
    candidateType: "host" | "srflx" | "prflx" | "relay" | null;
    protocol: string | null;
    relayProtocol: string | null;
    tcpType: string | null;
    networkType: string | null;
  }

  interface PeerNetworkQuality {
    rttMs: number | null;
    jitterMs: number | null;
    sampledAt: number | null;
    stale: boolean;
    source: "end-to-end" | "ice" | "unavailable";
    availableOutgoingBitrate: number | null;
    localCandidate: CandidateDiagnostics | null;
    remoteCandidate: CandidateDiagnostics | null;
    reliableBufferedAmount: number;
    realtimeBufferedAmount: number;
  }

  interface NetworkStats {
    state: "direct" | "mixed" | "recovering" | "relay";
    pathEpoch: number;
    primaryRelayId: string | null;
    warmRelayId: string | null;
    switching: boolean;
    lastSwitchReason: string;
    duplicateSuppressed: number;
    targets: Record<string, PeerPath>;
    quality: {
      peers: Record<string, PeerNetworkQuality>;
      rttP50Ms: number | null;
      rttP95Ms: number | null;
      jitterP95Ms: number | null;
    };
    realtime: {
      enabled: boolean;
      directOpen: number;
      relayOpen: number;
      maxBufferedBytes: number;
      bufferedAmountLowThreshold: number;
      reliableBufferedAmount: number;
      realtimeBufferedAmount: number;
      pending: number;
      sent: number;
      received: number;
      deferred: number;
      dropped: number;
      fallback: number;
    };
    coverage: {
      targets: number;
      direct: number;
      relay: number;
      unavailable: number;
    };
    relays: {
      limit: number;
      desired: number;
      total: number;
      open: number;
      connecting: number;
      pending: number;
      consensus: string[];
      proposals: string[];
      cooldown: string[];
    };
    lifecycle: {
      authExpiresAt: number | null;
      authRefreshCount: number;
      turnExpiresAt: number | null;
      turnRefreshCount: number;
      roomCapabilityExpiresAt: number | null;
      roomCapabilityRefreshCount: number;
      lastRoomCapabilityRefreshAt: number | null;
      iceCredentialRotations: number;
      lastIceCredentialRotationAt: number | null;
      lastIceCredentialRotationError: string | null;
    };
    wire?: {
      version: number;
      directFastPathSent: number;
      directFastPathReceived: number;
      encryptedSent: number;
      encryptedReceived: number;
      securityDrops: number;
      wssFallbackSent: number;
    };
    websocket?: {
      ready: boolean;
      wssRelayEnabled: boolean;
    };
    remoteRelayStates: Record<
      string,
      { relays: string[]; proposals: string[]; unavailable: string[]; ageMs: number }
    >;
  }

  interface RtcConnectionDiagnostics {
    id: string;
    relay: boolean;
    open: boolean;
    reason: string;
    connectionState: RTCPeerConnectionState | null;
    signalingState: RTCSignalingState | null;
    iceConnectionState: RTCIceConnectionState | null;
    iceGatheringState: RTCIceGatheringState | null;
    iceErrors: Array<{
      at: string;
      errorCode: number | null;
      errorText: string;
    }>;
    channels: {
      reliable: {
        open: boolean;
        bufferedAmount: number;
      };
      realtime: {
        supported: boolean;
        open: boolean;
        bufferedAmount: number;
      };
    };
    selectedCandidatePair: {
      state: string | null;
      nominated: boolean;
      currentRoundTripTime: number | null;
      availableOutgoingBitrate: number | null;
      bytesSent: number | null;
      bytesReceived: number | null;
      local: CandidateDiagnostics | null;
      remote: CandidateDiagnostics | null;
    } | null;
    dtlsState?: string;
    statsError?: string;
    capturedAt?: string;
  }

  interface RoomDiagnostics {
    capturedAt: string;
    network: NetworkStats;
    peers: PeerInfo[];
    serverRelay: {
      configured: boolean;
      available: boolean;
      expiresAt: number | null;
      transports: string[];
      forced: boolean;
      error: string | null;
    };
    connections: RtcConnectionDiagnostics[];
    history: RtcConnectionDiagnostics[];
  }

  interface StateManager {
    set<T>(key: string, value: T): this;
    get<T>(key: string): T | undefined;
    on<T>(key: string, callback: (value: T, previous: T | undefined) => void): () => void;
    off<T>(key: string, callback: (value: T, previous: T | undefined) => void): void;
    snapshot(): Record<string, unknown>;
  }

  interface Snapshot {
    _t?: number;
    [key: string]: unknown;
  }

  interface SnapshotInterpolator {
    push(key: string, snapshot: Snapshot): void;
    get<T extends Snapshot>(key: string, renderTime?: number): T | null;
    clear(key?: string): void;
  }

  interface RoomMetadata {
    roomId: string;
    players: number;
    owner?: string;
    hostPeerId?: string;
    open?: boolean;
    listed?: boolean;
    max?: number;
    [key: string]: unknown;
  }

  interface HostChangeEvent {
    hostId: string;
    previousHostId: string | null;
    isHost: boolean;
    epoch: number;
    checkpoint: unknown | null;
    reason: string;
  }

  interface TickerHandle {
    stop(): void;
    setHz(hz: number): void;
    running(): boolean;
  }

  interface Room {
    readonly roomId: string;
    readonly peerId: string;
    readonly topology: "host" | "mesh";
    readonly isHost: boolean;
    readonly hostId: string | null;
    readonly data: DataStore;
    readonly state: StateManager;
    readonly sync: SnapshotInterpolator;
    onMessage(callback: (message: unknown, fromPeerId: string) => void): this;
    onPeer(callback: (event: PeerEvent) => void): this;
    /** Host 迁移事件回调；新房主同时收到上一任房主设置的 checkpoint。 */
    onHostChange(callback: (event: HostChangeEvent) => void): this;
    /** 房主上报低频检查点（≤ 64 KiB），用于掉线/切后台时平滑交接房主。 */
    setHostCheckpoint(data: unknown): void;
    /** 基于 Web Worker 的后台免降频定时器，room.leave() 自动清理。 */
    createTicker(hz: number, callback: (dtMs: number, now: number) => void): TickerHandle;
    /** 可靠、有序消息；用于开火、伤害、结算、聊天等不可丢事件。 */
    send(message: unknown, toPeerId?: string): void;
    /** 只发给当前房主（host 拓扑非房主推荐用它代替全房广播，避免 O(N^2) 放大）。 */
    sendToHost(message: unknown): void;
    /**
     * 低延迟、无序、允许丢包的最新状态通道；拥塞时按目标合并为最新一条。
     * 适用于输入和状态快照，不适用于伤害、道具、结算等可靠事件。
     * 对不支持该能力的旧 SDK 对端会自动回退到可靠通道。
     */
    sendRealtime(message: unknown, toPeerId?: string): void;
    /** 低延迟只发给当前房主（输入/移动上行首选）。 */
    sendRealtimeToHost(message: unknown): void;
    /** 直连与 relay 列表；relay 的 role 标识主路径、暖备或候选。 */
    peers(): PeerInfo[];
    /** 只读诊断快照；路径选择由 SDK 自动管理。 */
    networkStats(): NetworkStats;
    /** 读取 RTC/ICE 与候选类型；不会返回候选 IP 地址。 */
    diagnostics(): Promise<RoomDiagnostics>;
    reconnect(peerId: string): void;
    announce(metadata?: Record<string, unknown>): Promise<{ ok: true }>;
    close(): Promise<{ ok: true }>;
    leave(): void;
  }

  interface JoinOptions {
    topology?: "host" | "mesh";
    sync?: { bufferSize?: number; interpDelayMs?: number };
    /** 默认 true（兼容旧作品）；新作品若走 sendToHost 建议设为 false 防止客户端误广播。 */
    forwardClientBroadcasts?: boolean;
    /** 可选：房主页面切后台超过指定毫秒时自动让贤给下一位在线玩家。 */
    migrateOnBackgroundMs?: number;
    /** 默认 true。false 时禁用 WebSocket 信令与 WSS 兜底，纯走 HTTP Long-Poll。 */
    websocket?: boolean;
    realtime?:
      | false
      | {
          /** 默认 true。false 时不协商低延迟 DataChannel。 */
          enabled?: boolean;
          /** 开始合并最新状态的发送缓冲阈值，默认 64 KiB。 */
          maxBufferedBytes?: number;
          /** DataChannel 低水位回调阈值，默认 16 KiB。 */
          bufferedAmountLowThreshold?: number;
          /** RTT/ICE 质量采样间隔，1000-10000ms，默认 2000ms。 */
          qualityIntervalMs?: number;
        };
  }

  type CollectionField =
    | { type: "number"; min: number; max: number; optional?: boolean }
    | { type: "string"; maxLength: number; optional?: boolean }
    | { type: "boolean"; optional?: boolean }
    | { type: "json"; optional?: boolean };
  interface CollectionDefinition {
    fields: Record<string, CollectionField>;
    read: "public" | "owner" | "server";
    write: "owner" | "creator" | "server";
    sortField?: string;
    filterField?: string;
    update?: "replace" | "max" | "min";
    maxRecordsPerPlayer?: number;
    maxRecords?: number;
  }
  interface CollectionRecord<T = Record<string, unknown>> {
    id: string; ownerId: string; key: string; value: T;
    version: number; createdAt: string; updatedAt: string;
  }
  interface CollectionInfo {
    id: string; workId: string; name: string;
    definition: CollectionDefinition; enabled: boolean; createdAt: string;
  }
  interface CollectionQuery {
    filter?: string; mine?: boolean; excludeSelf?: boolean;
    order?: "asc" | "desc"; limit?: number; cursor?: string;
  }
  interface Collection<T = Record<string, unknown>> {
    find(options?: { where?: CollectionFilter[]; mine?: boolean; excludeSelf?: boolean; orderBy?: { field: string; direction: "asc" | "desc" }[]; limit?: number; offset?: number }): Promise<{ records: CollectionRecord<T>[]; nextOffset: number | null }>;
    aggregate(options: { where?: CollectionFilter[]; mine?: boolean; metrics: { op: "count" | "sum" | "avg" | "min" | "max"; field?: string }[] }): Promise<{ metrics: { op: string; field?: string; value: number | null }[] }>;
    /** Creator-only permanent deletion; disable first and pass describe().collection.id. */
    drop(expectedId: string): Promise<{ ok: true }>;
    describe(): Promise<{ collection: CollectionInfo }>;
    /** Only the work creator may enable/disable the collection. */
    configure(enabled: boolean): Promise<{ ok: true }>;
    get(key: string, ownerId?: string): Promise<{ record: CollectionRecord<T> | null }>;
    /** replace requires expectedVersion: 0 for creation; updates also require expectedId. */
    put(key: string, value: T, options?: { expectedVersion: number; expectedId?: string }): Promise<{ record: CollectionRecord<T>; changed: boolean }>;
    remove(key: string, options: { expectedVersion: number; expectedId: string; ownerId?: string }): Promise<{ ok: true }>;
    query(options?: CollectionQuery): Promise<{ records: CollectionRecord<T>[]; nextCursor: string | null }>;
    sample(options?: Omit<CollectionQuery, "cursor" | "order">): Promise<{ records: CollectionRecord<T>[]; nextCursor: null }>;
  }

  interface CollectionFilter { field: string; op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in"; value: string | number | boolean | (string | number | boolean)[] }

  interface PurchaseOptions {
    /** 商品 ID：1-64 位字母、数字、下划线或连字符。 */
    itemId: string;
    /**
     * 花费的 V币金额（1 V币 = 1 元），一位小数：0.1-10000.0，且必须是 0.1 的整数倍。
     * 例：0.5、1.5、32.0。请直接传 V币数值，SDK 与服务端都按 V币 处理、不做单位换算；
     * 不要传内部最小单位或“分”，否则会按 10 倍金额扣费。
     */
    amount: number;
    /**
     * 幂等键：8-128 位可见 ASCII 字符，每笔新订单必须唯一（建议 crypto.randomUUID()）。
     * 网络失败或超时后重试同一笔订单时，必须复用同一个 requestId，服务端只会扣费一次。
     */
    requestId: string;
  }

  /** 一笔游戏内购记录；金额单位均为 V币（1 V币 = 1 元，一位小数）。 */
  interface CreditPurchase {
    /** 购买记录 ID；后端扣费成功后生成，可用于作者自己的发货去重。 */
    id: string;
    itemId: string;
    /** 本笔内购消耗的 V币。 */
    amount: number;
    /**
     * 本笔内购自动结算给作品创作者的分成（V币，服务端已扣除平台抽成）。
     * 仅供创作者统计展示；买家购买自己的道具时为 0。
     */
    creatorShare: number;
    /** ISO 8601 时间字符串。 */
    createdAt: string;
  }

  interface CreditState {
    /**
     * 当前玩家的总余额（V币，一位小数）：充值币 + 赠币。
     * 游戏内购只扣充值币、不能花赠币，因此内购可用余额是 balance - promoBalance。
     */
    balance: number;
    /** 其中平台赠送的赠币（V币）；只能用于平台内消费，不能用于游戏内购。 */
    promoBalance: number;
  }

  interface PurchaseResult {
    ok: true;
    /** 本次购买的记录 ID；重试命中幂等时仍是第一次扣费的同一个值。 */
    purchaseId: string;
    /** 服务端实际入账的道具 ID（用于校验回执属于当前订单）。 */
    itemId: string;
    /** 本次实际扣除的 V币 金额（回执校验用；重放时仍为该订单金额）。 */
    amount: number;
    /** 扣费后最新余额（V币，含赠币）；用接口返回值刷新 UI，不要本地推算。 */
    balance: number;
    /** true 表示命中幂等重放，本次没有再次扣费。 */
    replayed: boolean;
  }

  interface CreditsApi {
    /**
     * 当前玩家余额（V币）：balance 为总余额，promoBalance 为其中赠币。
     * 需要玩家已登录；不缓存，每次调用都请求最新余额。
     */
    balance(): Promise<CreditState>;
    /**
     * 花 V币购买游戏内道具（只扣充值币，不能花赠币）；requestId 必填且全局唯一以保证幂等。
     * 需要玩家已登录；余额不足会 reject 且 err.code === "INSUFFICIENT_CREDITS"
     * （err.status === 402，服务端文案带当前余额与所需金额）。
     * 网络失败重试必须复用同一 requestId，否则可能重复扣费；成功后以 purchaseId 为准发放道具。
     * 同一 requestId 换道具/金额会 reject（err.status === 409，err.code === "REPLAY_CONFLICT"），
     * 此时 err.existing = { itemId, amount } 是已存在订单，应改用新 requestId 重新下单。
     * 创作者分成由服务端自动结算（见 CreditPurchase.creatorShare），游戏无需自行转账。
     */
    purchase(options: PurchaseOptions): Promise<PurchaseResult>;
    /** 最近 20 笔游戏内购记录（含金额与创作者分成，单位 V币）。需要玩家已登录。 */
    purchases(): Promise<CreditPurchase[]>;
  }

  interface AssetManifestEntry {
    path: string;
    size: number;
    hash: string;
    encoding?: "gzip" | "br";
    blobUrl: string;
    cacheStrategy: "network" | "code-cache" | "opfs";
  }

  interface AssetManifest {
    version: 1;
    slug: string;
    releaseId: string;
    totalBytes: number;
    files: AssetManifestEntry[];
  }

  interface AssetCacheStats {
    codeCacheBytes: number;
    opfsBytes: number;
    totalCachedBytes: number;
    entryCount: number;
    storageQuota: number | null;
    storageUsage: number | null;
    persisted: boolean;
    hitCount: number;
    missCount: number;
    bytesFromCache: number;
    bytesFromNetwork: number;
  }

  interface AssetsApi {
    manifest(): Promise<AssetManifest | null>;
    prefetch(
      paths?: string[],
      onProgress?: (progress: { file?: string; doneBytes: number; totalBytes: number }) => void,
    ): Promise<{ ok: boolean; doneBytes: number; totalBytes: number; count?: number }>;
    stats(): Promise<AssetCacheStats>;
    clearCache(): Promise<{ ok: boolean }>;
    requestPersistentStorage(): Promise<boolean>;
  }

  interface SaveBlobInfo {
    slot: string;
    sizeBytes: number;
    sha256: string;
    contentType: string;
    updatedAt: string;
  }

  interface SaveBlobResult extends SaveBlobInfo {
    data: ArrayBuffer;
    blob: Blob;
  }

  interface SaveBlobApi {
    put(
      slot: string,
      data: Blob | ArrayBuffer | ArrayBufferView | string,
      options?: { contentType?: string },
    ): Promise<SaveBlobInfo>;
    get(slot: string): Promise<SaveBlobResult | null>;
    list(): Promise<SaveBlobInfo[]>;
    delete(slot: string): Promise<{ ok: boolean; deleted: boolean }>;
  }

  interface Client {
    readonly functions: {
      call<T = unknown>(name: string, input: unknown, options: { requestId: string }): Promise<{ result: T; version: number; replayed: boolean }>;
    };
    readonly collections: {
      /** Creator-only immutable declaration; identical declarations are safe to repeat. */
      define(name: string, definition: CollectionDefinition): Promise<{ collection: CollectionInfo }>;
      open<T = Record<string, unknown>>(name: string): Collection<T>;
    };
    /** 玩家 V币 与游戏内购（Beta 3.11.0）；需要玩家已登录后使用。 */
    readonly credits: CreditsApi;
    readonly work: string;
    readonly apiBase: string;
    readonly save: DataStore & { readonly blob: SaveBlobApi };
    readonly global: DataStore;
    readonly assets: AssetsApi;
    readonly rooms: {
      list(): Promise<RoomMetadata[]>;
      get(roomId: string): Promise<RoomMetadata | null>;
      quickJoin(options?: {
        filter?: (room: RoomMetadata) => boolean;
      }): Promise<string | null>;
      diffMods(
        roomMods: Array<{ modId: string; version?: string; title?: string }>,
        localMods?: Array<{ modId: string; version?: string; title?: string }>,
      ): {
        compatible: boolean;
        missing: Array<{ modId: string; version?: string; title?: string }>;
        versionMismatch: Array<{ modId: string; requiredVersion?: string; localVersion?: string; title?: string }>;
        extra: Array<{ modId: string; version?: string; title?: string }>;
      };
    };
    readonly room: {
      join(roomId: string, options?: JoinOptions): Promise<Room>;
    };
    readonly user: User | null;
    /** 打开 VibeHub 授权弹窗；与 VibeNet 贡献生命周期无关。 */
    login(): Promise<User>;
    /**
     * 同步清除当前 SDK 实例的 token、用户状态和当前玩家缓存。
     * 同时禁止本机自动恢复，并异步撤销此设备的该游戏授权记忆。
     * 不退出 VibeHub 主站、不删除云存档、不自动离开 Room，也不启停 VibeNet 贡献。
     */
    logout(): void;
    isLoggedIn(): boolean;
    onAuthChange(callback: (user: User | null) => void): () => void;
  }
}

declare const VibeHub: {
  readonly version: string;
  readonly channel: "stable" | "beta" | "unknown";
  init(options: {
    /** 项目 slug，来自 vibeapps 试玩路径或 vibehub list；不是主站 /works/ 的作品 ID。 */
    work: string;
    apiBase?: string;
    /** 默认尝试在 VibeHub 游玩页恢复已记住的授权（最多等待 2 秒），失败保持游客。false 关闭自动恢复。 */
    autoLogin?: boolean;
  }): Promise<VibeHubSDK.Client>;
};
