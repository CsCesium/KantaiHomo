import router from '@ohos.router';
import promptAction from '@ohos.promptAction';
import { webview } from '@kit.ArkWeb';
import { kvGetString, kvSet, kvGetBool, kvGetNumber, kvDelete } from '../../infra/storage/kv';
import { HOME_URL, USER_AGENT } from '../../infra/web/config';
import { BLOCK_WEB_SHORTCUTS, BLOCK_WEB_SHORTCUTS_DEFAULT } from '../../infra/web/input/webShortcuts';
import { APP_STORAGE_SHOW_SIDEBAR, APP_STORAGE_SIDEBAR_SHOW_AVATAR, APP_STORAGE_FLOAT_OVERLAY_AUTO_BATTLE_PREVIEW, APP_STORAGE_YASEN_DETECT_ENABLED, APP_STORAGE_ADVANCE_GUARD_ENABLED, APP_STORAGE_REPAIR_ALERT_ENABLED, APP_STORAGE_INJECT_FPS, APP_STORAGE_INJECT_TOUCH_PATCH, APP_STORAGE_INJECT_TOUCH_HOVER, APP_STORAGE_INJECT_TOUCH_WHEEL, APP_STORAGE_INJECT_TOUCH_WHEEL_SENSITIVITY, APP_STORAGE_INJECT_TICKER_RAF, APP_STORAGE_INJECT_PIXI_PATCH, APP_STORAGE_PANEL_SHOW_KAISYUU, APP_STORAGE_PANEL_SHOW_PROFICIENCY, APP_STORAGE_GAME_SIZE_COMPACT, APP_STORAGE_GAME_SIZE_EXPANDED } from '../../ability/Entry';
import { setAlertConfig } from '../../features/alerts';
import type { AlertMode } from '../../features/alerts';
import {
  APP_STORAGE_EXPEDITION_REMINDER_ENABLED,
  APP_STORAGE_EXPEDITION_REMINDER_STATUS,
  getExpeditionReminderService,
} from '../../features/alerts/module/expeditionReminder';
import { getRefreshReminderService } from '../../features/alerts/module/refreshReminder';
import { getHarborReminderService } from '../../features/alerts/module/harborReminder';
import { calendarReminder, CALENDAR_REMINDER_STATUS } from '../../features/alerts/module/calendarReminder';
import {
  CALENDAR_DURATION_DEFAULT_MINUTES,
  CALENDAR_DURATION_KEY,
  CALENDAR_DURATION_MAX_MINUTES,
  CALENDAR_DURATION_MIN_MINUTES,
  CALENDAR_DURATION_STEP_MINUTES,
  CALENDAR_IMPORTANT_DEFAULT,
  CALENDAR_IMPORTANT_KEY,
  formatCalendarDuration,
  normalizeCalendarDurationMinutes,
} from '../../features/alerts/module/calendarOptions';
import {
  HARBOR_TIMER_ENABLED, HARBOR_REPAIR_MINUTES, HARBOR_SUPPLY_MINUTES, HarborTimerKind,
  harborReminderMinutesKey, normalizeHarborReminderMinutes, parseHarborReminderMinutes,
} from '../../features/alerts/module/harborTimer';
import { RefreshReminderKind, REFRESH_REMINDER_STATUS } from '../../features/alerts/module/refreshSchedule';
import { getExpeditionLiveNotificationService } from '../../features/alerts/module/expeditionNotification';
import { GAME_SIZE_DEFAULT_PERCENT, GAME_SIZE_MAX_PERCENT, GAME_SIZE_MIN_PERCENT, GAME_SIZE_STEP_PERCENT, normalizeGameSizePercent } from '../../infra/web/layout/gameSize';
import { APP_STORAGE_GAME_SIZE_TRIFOLD } from '../../ability/Entry';
import {
  TOUCH_WHEEL_SENSITIVITY_DEFAULT_PERCENT,
  TOUCH_WHEEL_SENSITIVITY_MAX_PERCENT,
  TOUCH_WHEEL_SENSITIVITY_MIN_PERCENT,
  TOUCH_WHEEL_SENSITIVITY_STEP_PERCENT,
  normalizeTouchWheelSensitivityPercent
} from '../../infra/web/input/touchWheelSensitivity';
import {
  APP_STORAGE_RESOURCE_CACHE_AUDIO,
  APP_STORAGE_RESOURCE_CACHE_ENABLED,
  clearResourceCache,
  getResourceCacheStats,
} from '../../features/resourceCache';
import type { ResourceCacheStats } from '../../features/resourceCache';
import { APP_STORAGE_SHIP_MODS_ENABLED } from '../../features/shipMods/model';
import ReferenceDataPanel from './components/ReferenceDataPanel';
import SettingsSection from './components/SettingsSection';

@Entry
@Component
struct Setting {
  // ── Game config ────────────────────────────────────────────────
  @State private homeUrl: string = HOME_URL;
  @State private userAgent: string = USER_AGENT ?? '';

  // ── Account ────────────────────────────────────────────────────
  @State private username: string = '';
  @State private password: string = '';
  @State private showPassword: boolean = false;

  // ── UI preferences ─────────────────────────────────────────────
  /** Two-way binding to AppStorage; writing this immediately updates WebHost. */
  @StorageLink(APP_STORAGE_SHOW_SIDEBAR) private showSidebar: boolean = true;
  @StorageLink(BLOCK_WEB_SHORTCUTS) private blockWebShortcuts: boolean = BLOCK_WEB_SHORTCUTS_DEFAULT;
  /** Two-way binding to AppStorage; writing this immediately updates sidebar badges. */
  @StorageLink(APP_STORAGE_SIDEBAR_SHOW_AVATAR) private sidebarShowAvatar: boolean = true;
  @StorageLink(APP_STORAGE_FLOAT_OVERLAY_AUTO_BATTLE_PREVIEW) private autoBattlePreviewFloatOverlay: boolean = true;
  @StorageLink(APP_STORAGE_GAME_SIZE_COMPACT) private compactGameSizePercent: number = GAME_SIZE_DEFAULT_PERCENT;
  @StorageLink(APP_STORAGE_GAME_SIZE_EXPANDED) private expandedGameSizePercent: number = GAME_SIZE_DEFAULT_PERCENT;
  @StorageLink(APP_STORAGE_GAME_SIZE_TRIFOLD) private triFoldGameSizePercent: number = GAME_SIZE_DEFAULT_PERCENT;
  @StorageLink(APP_STORAGE_RESOURCE_CACHE_ENABLED) private resourceCacheEnabled: boolean = false;
  @StorageLink(APP_STORAGE_RESOURCE_CACHE_AUDIO) private resourceCacheAudioEnabled: boolean = false;
  @StorageProp(APP_STORAGE_SHIP_MODS_ENABLED) private shipModsEnabled: boolean = false;
  @State private shipModsSaving: boolean = false;
  /** Two-way binding to AppStorage; writing this immediately updates WebHost injection. */
  @StorageLink(APP_STORAGE_YASEN_DETECT_ENABLED) private yasenAlertEnabled: boolean = true;
  /** Two-way binding to AppStorage; writing this immediately updates WebHost injection. */
  @StorageLink(APP_STORAGE_ADVANCE_GUARD_ENABLED) private advanceGuardEnabled: boolean = true;
  @StorageLink(APP_STORAGE_INJECT_FPS) private injectFpsEnabled: boolean = false;
  @StorageLink(APP_STORAGE_INJECT_TOUCH_PATCH) private injectTouchPatch: boolean = false;
  @StorageLink(APP_STORAGE_INJECT_TOUCH_HOVER) private injectTouchHover: boolean = true;
  @StorageLink(APP_STORAGE_INJECT_TOUCH_WHEEL) private injectTouchWheel: boolean = true;
  @StorageLink(APP_STORAGE_INJECT_TOUCH_WHEEL_SENSITIVITY)
  private touchWheelSensitivityPercent: number = TOUCH_WHEEL_SENSITIVITY_DEFAULT_PERCENT;
  @StorageLink(APP_STORAGE_INJECT_TICKER_RAF) private injectTickerRaf: boolean = false;
  @StorageLink(APP_STORAGE_INJECT_PIXI_PATCH) private injectPixiPatch: boolean = false;
  /** Equipment label badge overlays in main panel. */
  @StorageLink(APP_STORAGE_PANEL_SHOW_KAISYUU) private panelShowKaisyuu: boolean = true;
  @StorageLink(APP_STORAGE_PANEL_SHOW_PROFICIENCY) private panelShowProficiency: boolean = true;

  // ── Alert settings ─────────────────────────────────────────────
  @State private battleResultAlertEnabled: boolean = true;
  @State private repairAlertEnabled: boolean = true;
  @State private alertMode: AlertMode = 'both';
  @StorageProp(APP_STORAGE_EXPEDITION_REMINDER_ENABLED) private expeditionReminderEnabled: boolean = true;
  @StorageProp(APP_STORAGE_EXPEDITION_REMINDER_STATUS) private expeditionReminderStatus: string = '正在检查系统提醒';
  @State private expeditionReminderBusy: boolean = false;
  @StorageProp('alerts.refresh.practice.enabled') private practiceRefreshEnabled: boolean = false;
  @StorageProp('alerts.refresh.senka.enabled') private senkaRefreshEnabled: boolean = false;
  @StorageProp('alerts.refresh.eo.enabled') private eoRefreshEnabled: boolean = false;
  @StorageProp(REFRESH_REMINDER_STATUS) private refreshReminderStatus: string = '已关闭时间点提醒';
  @State private refreshReminderBusy: boolean = false;
  @StorageProp(HARBOR_TIMER_ENABLED) private harborTimerEnabled: boolean = true;
  @StorageProp(CALENDAR_REMINDER_STATUS) private calendarReminderStatus: string = '备用提醒使用系统日历，请先授权';
  @State private calendarReminderBusy: boolean = false;
  @State private calendarImportant: boolean = CALENDAR_IMPORTANT_DEFAULT;
  @State private calendarDurationMinutes: number = CALENDAR_DURATION_DEFAULT_MINUTES;
  @State private harborRepairMinutes: number[] = [20];
  @State private harborSupplyMinutes: number[] = [15, 30];
  @State private harborMinutesBusy: boolean = false;
  @State private harborMinutesError: string = '';

  private async onHarborMinuteToggle(kind: HarborTimerKind, minute: number, checked: boolean): Promise<void> {
    if (this.harborMinutesBusy) return;
    const current = kind === 'repair' ? this.harborRepairMinutes : this.harborSupplyMinutes;
    const next = normalizeHarborReminderMinutes(kind,
      checked ? [...current, minute] : current.filter(value => value !== minute));
    this.harborMinutesBusy = true;
    this.harborMinutesError = '';
    try {
      await getHarborReminderService().setReminderMinutes(kind, next);
      if (kind === 'repair') this.harborRepairMinutes = next;
      else this.harborSupplyMinutes = next;
    } catch (error) {
      this.harborMinutesError = `提醒档位设置失败：${(error as Error).message}`;
    } finally { this.harborMinutesBusy = false; }
  }

  private async authorizeCalendarReminders(): Promise<void> {
    if (this.calendarReminderBusy) return;
    this.calendarReminderBusy = true;
    try {
      if (!await calendarReminder.requestPermission()) return;
      await getExpeditionReminderService().syncFromDb();
      await getRefreshReminderService().sync();
      await getHarborReminderService().sync();
    } catch (error) {
      AppStorage.setOrCreate(CALENDAR_REMINDER_STATUS, `日历授权或登记失败：${(error as Error).message}`);
    } finally { this.calendarReminderBusy = false; }
  }

  /** 改设置后重新对账，让已登记日程按新的类型和时长就地更新。 */
  private async resyncCalendarReminders(): Promise<void> {
    try {
      if (!await calendarReminder.isEnabled()) return;
      await getExpeditionReminderService().syncFromDb();
      await getRefreshReminderService().sync();
      await getHarborReminderService().sync();
    } catch (error) {
      console.warn('[Setting] calendar resync:', String(error));
    }
  }

  private onCalendarImportantToggle(v: boolean): void {
    this.calendarImportant = v;
    // 失败写回本段落已有的状态行，与授权/登记的反馈走同一个通道。
    void calendarReminder.setImportant(v)
      .then(() => this.resyncCalendarReminders())
      .catch((error: Error) => {
        AppStorage.setOrCreate(CALENDAR_REMINDER_STATUS, `重要提醒设置保存失败：${error.message}`);
      });
  }

  private onCalendarDurationChange(value: number): void {
    const next: number = normalizeCalendarDurationMinutes(value);
    if (next === this.calendarDurationMinutes) return;
    this.calendarDurationMinutes = next;
    void calendarReminder.setDurationMinutes(next)
      .then(() => this.resyncCalendarReminders())
      .catch((error: Error) => {
        AppStorage.setOrCreate(CALENDAR_REMINDER_STATUS, `通知时长保存失败：${error.message}`);
      });
  }

  // ── Toast settings ─────────────────────────────────────────────
  @State private toastEnabled: boolean = true;
  @State private devResultToastEnabled: boolean = true;
  @State private buildResultToastEnabled: boolean = true;
  @State private remodelResultToastEnabled: boolean = true;
  @State private powerupResultToastEnabled: boolean = true;

  // ── UI state ───────────────────────────────────────────────────
  @State private configDirty: boolean = false;
  @State private accountDirty: boolean = false;
  @State private resourceCacheFileCount: number = 0;
  @State private resourceCacheSizeText: string = '0 B';
  @State private resourceCacheSessionText: string = '命中 0 / 未命中 0 / 下载 0';
  @State private resourceCachePendingText: string = '等待 0 / 失败 0';
  @State private resourceCacheStatsRefreshing: boolean = false;

  aboutToAppear(): void {
    void getRefreshReminderService().sync();
    void this.loadAll();
    void this.refreshResourceCacheStats();
  }

  private async onRefreshReminderToggle(kind: RefreshReminderKind, enabled: boolean): Promise<void> {
    if (this.refreshReminderBusy) return;
    this.refreshReminderBusy = true;
    try {
      await getRefreshReminderService().setEnabled(kind, enabled);
      if (enabled) {
        await calendarReminder.requestPermission();
        await getRefreshReminderService().sync();
      }
    } catch (error) {
      console.warn('[Setting] refresh reminder:', String(error));
      AppStorage.setOrCreate(REFRESH_REMINDER_STATUS, `设置或日历授权失败：${(error as Error).message}`);
    } finally { this.refreshReminderBusy = false; }
  }

  private async retryRefreshReminders(): Promise<void> {
    if (this.refreshReminderBusy) return;
    this.refreshReminderBusy = true;
    try {
      if (!await calendarReminder.requestPermission()) return;
      await getRefreshReminderService().sync();
    } catch (error) {
      console.warn('[Setting] refresh reminder permission:', String(error));
      AppStorage.setOrCreate(REFRESH_REMINDER_STATUS, `日历授权失败：${(error as Error).message}`);
    } finally { this.refreshReminderBusy = false; }
  }

  private async loadAll(): Promise<void> {
    const results = await Promise.all([
      kvGetString('config.homeUrl', HOME_URL),
      kvGetString('config.userAgent', USER_AGENT ?? ''),
      kvGetString('account.username', ''),
      kvGetString('account.password', ''),
      kvGetBool('alerts.battle.enabled', true),
      kvGetBool(APP_STORAGE_REPAIR_ALERT_ENABLED, true),
      kvGetString('alerts.mode', 'both'),
      kvGetBool('alerts.toast.enabled', true),
      kvGetBool('alerts.toast.dev.enabled', true),
      kvGetBool('alerts.toast.build.enabled', true),
      kvGetBool('alerts.toast.remodel.enabled', true),
      kvGetBool('alerts.toast.powerup.enabled', true),
      kvGetBool(CALENDAR_IMPORTANT_KEY, CALENDAR_IMPORTANT_DEFAULT),
      kvGetNumber(CALENDAR_DURATION_KEY, CALENDAR_DURATION_DEFAULT_MINUTES),
      kvGetString(harborReminderMinutesKey('repair'), ''),
      kvGetString(harborReminderMinutesKey('supply'), ''),
    ]);
    this.homeUrl = results[0] as string;
    this.userAgent = results[1] as string;
    this.username = results[2] as string;
    this.password = results[3] as string;
    this.battleResultAlertEnabled = results[4] as boolean;
    this.repairAlertEnabled = results[5] as boolean;
    this.alertMode = (results[6] as string) as AlertMode;
    this.toastEnabled = results[7] as boolean;
    this.devResultToastEnabled = results[8] as boolean;
    this.buildResultToastEnabled = results[9] as boolean;
    this.remodelResultToastEnabled = results[10] as boolean;
    this.powerupResultToastEnabled = results[11] as boolean;
    this.calendarImportant = results[12] as boolean;
    this.calendarDurationMinutes = normalizeCalendarDurationMinutes(results[13] as number);
    this.harborRepairMinutes = parseHarborReminderMinutes('repair', results[14] as string);
    this.harborSupplyMinutes = parseHarborReminderMinutes('supply', results[15] as string);
    this.configDirty = false;
    this.accountDirty = false;
  }

  private applyAlertMode(mode: AlertMode): void {
    this.alertMode = mode;
    void kvSet('alerts.mode', mode);
    setAlertConfig({
      enableVibrate: mode === 'vibrate' || mode === 'both',
      enableNotification: mode === 'ring' || mode === 'both',
    });
  }

  private onYasenToggle(v: boolean): void {
    this.yasenAlertEnabled = v;           // writes AppStorage → WebHost re-injects on next load
    void kvSet(APP_STORAGE_YASEN_DETECT_ENABLED, v);
    setAlertConfig({ enableYasenAlert: v });
  }

  private onBattleResultToggle(v: boolean): void {
    this.battleResultAlertEnabled = v;
    void kvSet('alerts.battle.enabled', v);
    setAlertConfig({ enableBattleResultAlert: v });
  }

  private onRepairAlertToggle(v: boolean): void {
    this.repairAlertEnabled = v;
    void kvSet(APP_STORAGE_REPAIR_ALERT_ENABLED, v);
    setAlertConfig({ enableRepairAlert: v });
  }

  private onExpeditionReminderToggle(enabled: boolean): void {
    void getExpeditionReminderService().setEnabled(enabled).then(async () => {
      if (enabled) await this.retryExpeditionReminders();
    }).catch(() => {
      promptAction.showToast({ message: '远征提醒设置保存失败，请重试' });
    });
  }

  private async retryExpeditionReminders(): Promise<void> {
    if (this.expeditionReminderBusy) return;
    this.expeditionReminderBusy = true;
    try {
      await calendarReminder.requestPermission();
    } catch (_) {
      promptAction.showToast({ message: '请在系统设置中允许本应用访问日历' });
    } finally {
      await getExpeditionReminderService().syncFromDb();
      await getExpeditionLiveNotificationService().refresh(true);
      this.expeditionReminderBusy = false;
    }
  }

  private onToastToggle(v: boolean): void {
    this.toastEnabled = v;
    void kvSet('alerts.toast.enabled', v);
    setAlertConfig({ enableToast: v });
  }

  private onDevResultToastToggle(v: boolean): void {
    this.devResultToastEnabled = v;
    void kvSet('alerts.toast.dev.enabled', v);
    setAlertConfig({ enableDevResultToast: v });
  }

  private onBuildResultToastToggle(v: boolean): void {
    this.buildResultToastEnabled = v;
    void kvSet('alerts.toast.build.enabled', v);
    setAlertConfig({ enableBuildResultToast: v });
  }

  private onRemodelResultToastToggle(v: boolean): void {
    this.remodelResultToastEnabled = v;
    void kvSet('alerts.toast.remodel.enabled', v);
    setAlertConfig({ enableRemodelResultToast: v });
  }

  private onPowerupResultToastToggle(v: boolean): void {
    this.powerupResultToastEnabled = v;
    void kvSet('alerts.toast.powerup.enabled', v);
    setAlertConfig({ enablePowerupResultToast: v });
  }

  private onAdvanceGuardToggle(v: boolean): void {
    this.advanceGuardEnabled = v;   // writes AppStorage → WebHost re-injects on next load
    void kvSet(APP_STORAGE_ADVANCE_GUARD_ENABLED, v);
  }

  private onInjectFpsToggle(v: boolean): void {
    this.injectFpsEnabled = v;
    void kvSet(APP_STORAGE_INJECT_FPS, v);
  }

  private onInjectTouchPatchToggle(v: boolean): void {
    this.injectTouchPatch = v;
    void kvSet(APP_STORAGE_INJECT_TOUCH_PATCH, v);
  }

  private onInjectTouchHoverToggle(v: boolean): void {
    this.injectTouchHover = v;
    void kvSet(APP_STORAGE_INJECT_TOUCH_HOVER, v);
  }

  private onInjectTouchWheelToggle(v: boolean): void {
    this.injectTouchWheel = v;
    void kvSet(APP_STORAGE_INJECT_TOUCH_WHEEL, v);
  }

  private onTouchWheelSensitivityChange(value: number): void {
    const next: number = normalizeTouchWheelSensitivityPercent(value);
    this.touchWheelSensitivityPercent = next;
    void kvSet(APP_STORAGE_INJECT_TOUCH_WHEEL_SENSITIVITY, next);
  }

  private onInjectTickerRafToggle(v: boolean): void {
    this.injectTickerRaf = v;
    void kvSet(APP_STORAGE_INJECT_TICKER_RAF, v);
  }

  private onInjectPixiPatchToggle(v: boolean): void {
    this.injectPixiPatch = v;
    void kvSet(APP_STORAGE_INJECT_PIXI_PATCH, v);
  }

  private onPanelShowKaisyuuToggle(v: boolean): void {
    this.panelShowKaisyuu = v;
    void kvSet(APP_STORAGE_PANEL_SHOW_KAISYUU, v);
  }

  private onPanelShowProficiencyToggle(v: boolean): void {
    this.panelShowProficiency = v;
    void kvSet(APP_STORAGE_PANEL_SHOW_PROFICIENCY, v);
  }

  private onSidebarShowAvatarToggle(v: boolean): void {
    this.sidebarShowAvatar = v;
    void kvSet(APP_STORAGE_SIDEBAR_SHOW_AVATAR, v);
  }

  private onAutoBattlePreviewFloatOverlayToggle(v: boolean): void {
    this.autoBattlePreviewFloatOverlay = v;
    void kvSet(APP_STORAGE_FLOAT_OVERLAY_AUTO_BATTLE_PREVIEW, v);
  }

  private setCompactGameSizePercent(value: number): void {
    const next: number = normalizeGameSizePercent(value);
    if (next === this.compactGameSizePercent) {
      return;
    }
    this.compactGameSizePercent = next;
    void kvSet(APP_STORAGE_GAME_SIZE_COMPACT, next);
  }

  private setExpandedGameSizePercent(value: number): void {
    const next: number = normalizeGameSizePercent(value);
    if (next === this.expandedGameSizePercent) {
      return;
    }
    this.expandedGameSizePercent = next;
    void kvSet(APP_STORAGE_GAME_SIZE_EXPANDED, next);
  }

  private setTriFoldGameSizePercent(value: number): void {
    const next: number = normalizeGameSizePercent(value);
    if (next === this.triFoldGameSizePercent) {
      return;
    }
    this.triFoldGameSizePercent = next;
    void kvSet(APP_STORAGE_GAME_SIZE_TRIFOLD, next);
  }

  private onResourceCacheToggle(v: boolean): void {
    this.resourceCacheEnabled = v;
    void kvSet(APP_STORAGE_RESOURCE_CACHE_ENABLED, v);
    void this.refreshResourceCacheStats();
  }

  private async onShipModsToggle(enabled: boolean): Promise<void> {
    if (this.shipModsSaving) return;
    this.shipModsSaving = true;
    try {
      await kvSet(APP_STORAGE_SHIP_MODS_ENABLED, enabled);
      AppStorage.setOrCreate(APP_STORAGE_SHIP_MODS_ENABLED, enabled);
      promptAction.showToast({ message: '设置已保存，请刷新游戏以更新已载入的立绘', duration: 3000 });
    } catch (_) {
      promptAction.showToast({ message: '立绘魔改设置保存失败，请重试' });
    } finally { this.shipModsSaving = false; }
  }

  private onResourceCacheAudioToggle(v: boolean): void {
    this.resourceCacheAudioEnabled = v;
    void kvSet(APP_STORAGE_RESOURCE_CACHE_AUDIO, v);
    void this.refreshResourceCacheStats();
  }

  private async saveConfig(): Promise<void> {
    const url = this.homeUrl.trim() || HOME_URL;
    const ua = this.userAgent.trim();
    await Promise.all([
      kvSet('config.homeUrl', url),
      kvSet('config.userAgent', ua || (USER_AGENT ?? '')),
    ]);
    this.configDirty = false;
    promptAction.showToast({ message: '配置已保存，重新进入游戏后生效', duration: 2500 });
  }

  private async resetConfig(): Promise<void> {
    this.homeUrl = HOME_URL;
    this.userAgent = USER_AGENT ?? '';
    await Promise.all([
      kvSet('config.homeUrl', HOME_URL),
      kvSet('config.userAgent', USER_AGENT ?? ''),
    ]);
    this.configDirty = false;
    promptAction.showToast({ message: '已重置为默认值', duration: 2000 });
  }

  private async saveAccount(): Promise<void> {
    await Promise.all([
      kvSet('account.username', this.username),
      kvSet('account.password', this.password),
    ]);
    this.accountDirty = false;
    promptAction.showToast({ message: '账号信息已保存', duration: 2000 });
  }

  private async clearAccount(): Promise<void> {
    this.username = '';
    this.password = '';
    await Promise.all([
      kvDelete('account.username'),
      kvDelete('account.password'),
    ]);
    this.accountDirty = false;
    promptAction.showToast({ message: '已清除账号信息', duration: 2000 });
  }

  private doClearCookies(): void {
    try {
      webview.WebCookieManager.clearAllCookiesSync();
      promptAction.showToast({ message: 'Cookies 已清除', duration: 2000 });
    } catch (e) {
      promptAction.showToast({ message: '清除失败: ' + String(e), duration: 2500 });
    }
  }

  private async doClearCache(): Promise<void> {
    await kvSet('clear.cache.pending', true);
    promptAction.showToast({ message: '缓存将在下次进入游戏时清除', duration: 2500 });
  }

  private async doClearResourceCache(): Promise<void> {
    try {
      await clearResourceCache();
      await this.refreshResourceCacheStats();
      promptAction.showToast({ message: '资源缓存已清除', duration: 2000 });
    } catch (e) {
      promptAction.showToast({ message: '清除失败: ' + String(e), duration: 2500 });
    }
  }

  private formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
    const mb = kb / 1024;
    if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
    const gb = mb / 1024;
    return `${gb.toFixed(gb >= 100 ? 0 : 1)} GB`;
  }

  private applyResourceCacheStats(stats: ResourceCacheStats): void {
    this.resourceCacheFileCount = stats.fileCount;
    this.resourceCacheSizeText = this.formatBytes(stats.totalBytes);
    this.resourceCacheSessionText =
      `命中 ${stats.hitCount} / 未命中 ${stats.missCount} / 下载 ${stats.downloadSuccessCount}`;
    this.resourceCachePendingText =
      `等待 ${stats.pendingDownloadCount} / 失败 ${stats.downloadFailCount}`;
  }

  private async refreshResourceCacheStats(): Promise<void> {
    if (this.resourceCacheStatsRefreshing) return;
    this.resourceCacheStatsRefreshing = true;
    try {
      const stats = await getResourceCacheStats();
      this.applyResourceCacheStats(stats);
    } catch (_e) {
      this.resourceCacheFileCount = 0;
      this.resourceCacheSizeText = '统计失败';
      this.resourceCacheSessionText = '命中 0 / 未命中 0 / 下载 0';
      this.resourceCachePendingText = '等待 0 / 失败 0';
    } finally {
      this.resourceCacheStatsRefreshing = false;
    }
  }

  // ── Builders ───────────────────────────────────────────────────

  @Builder
  private FieldLabel(label: string) {
    Text(label)
      .fontSize(13)
      .fontColor('#5A7A8A')
      .padding({ left: 2, bottom: 4 })
      .width('100%')
  }

  @Builder
  private ActionBtn(label: string, color: string, action: () => void) {
    Button(label, { type: ButtonType.Normal })
      .fontSize(14)
      .fontWeight(FontWeight.Medium)
      .fontColor(color)
      .backgroundColor('#0E1820')
      .border({ width: 1, color: color === '#C0313A' ? '#3A1018' : '#1C3348' })
      .borderRadius(8)
      .height(42)
      .onClick(action)
  }

  @Builder
  private ToggleRow(label: string, desc: string, isOn: boolean, onChange: (v: boolean) => void) {
    Row() {
      Column({ space: 3 }) {
        Text(label)
          .fontSize(15)
          .fontColor('#A09080')
        Text(desc)
          .fontSize(12)
          .fontColor('#3A4A55')
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      Toggle({ type: ToggleType.Switch, isOn: isOn })
        .selectedColor('#6A9AB5')
        .switchPointColor('#FFFFFF')
        .onChange(onChange)
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  private PercentSliderRow(label: string, desc: string, value: number, onChange: (v: number) => void) {
    Column({ space: 10 }) {
      Row() {
        Column({ space: 3 }) {
          Text(label)
            .fontSize(15)
            .fontColor('#A09080')
          Text(desc)
            .fontSize(12)
            .fontColor('#3A4A55')
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        Text(`${value}%`)
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .fontColor('#90B0C0')
          .width(64)
          .textAlign(TextAlign.End)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Slider({
        value: value,
        min: TOUCH_WHEEL_SENSITIVITY_MIN_PERCENT,
        max: TOUCH_WHEEL_SENSITIVITY_MAX_PERCENT,
        step: TOUCH_WHEEL_SENSITIVITY_STEP_PERCENT
      })
        .selectedColor('#6A9AB5')
        .trackColor('#1C2E3A')
        .blockColor('#FFFFFF')
        .showTips(true)
        .onChange((v: number) => { onChange(v); })

      Row() {
        Text(`${TOUCH_WHEEL_SENSITIVITY_MIN_PERCENT}%`)
          .fontSize(11)
          .fontColor('#3A4A55')
        Blank()
        Text(`${TOUCH_WHEEL_SENSITIVITY_MAX_PERCENT}%`)
          .fontSize(11)
          .fontColor('#3A4A55')
      }
      .width('100%')
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
  }

  @Builder
  private CalendarDurationRow() {
    Column({ space: 10 }) {
      Row() {
        Column({ space: 3 }) {
          Text('通知时长')
            .fontSize(15)
            .fontColor('#A09080')
          Text('写入系统日历的日程长度，提醒条目在这段时间内保持活跃')
            .fontSize(12)
            .fontColor('#3A4A55')
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        Text(formatCalendarDuration(this.calendarDurationMinutes))
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .fontColor('#90B0C0')
          .width(88)
          .textAlign(TextAlign.End)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Slider({
        value: this.calendarDurationMinutes,
        min: CALENDAR_DURATION_MIN_MINUTES,
        max: CALENDAR_DURATION_MAX_MINUTES,
        step: CALENDAR_DURATION_STEP_MINUTES,
      })
        .width('100%')
        .selectedColor('#6A9AB5')
        .trackColor('#1C2E3A')
        .blockColor('#90B0C0')
        .onChange((value: number) => { this.onCalendarDurationChange(value); })

      Row() {
        Text(formatCalendarDuration(CALENDAR_DURATION_MIN_MINUTES))
          .fontSize(11)
          .fontColor('#3A4A55')
        Blank()
        Text(formatCalendarDuration(CALENDAR_DURATION_MAX_MINUTES))
          .fontSize(11)
          .fontColor('#3A4A55')
      }
      .width('100%')
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
  }

  @Builder
  private HarborReminderMinutesRow(kind: HarborTimerKind) {
    Column({ space: 8 }) {
      Text(kind === 'repair' ? '明石维修提醒档位' : '野埼给粮提醒档位')
        .fontSize(15)
        .fontColor('#A09080')
      Text(kind === 'repair' ? '20 分钟后可回港维修；取消勾选则不提醒' :
        '每 15 分钟一个有效提升档位，可多选；全部取消则不提醒')
        .fontSize(12)
        .fontColor('#667888')
      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach(kind === 'repair' ? HARBOR_REPAIR_MINUTES : HARBOR_SUPPLY_MINUTES, (minute: number) => {
          Row({ space: 4 }) {
            Checkbox()
              .select((kind === 'repair' ? this.harborRepairMinutes : this.harborSupplyMinutes).includes(minute))
              .selectedColor('#6A9AB5')
              .width(18)
              .height(18)
              .onChange((checked: boolean) => { void this.onHarborMinuteToggle(kind, minute, checked); })
            Text(`${minute} 分钟`).fontSize(13).fontColor('#90B0C0')
          }
          .height(36)
          .margin({ right: 12 })
        }, (minute: number) => `${kind}-${minute}`)
      }
      .enabled(!this.harborMinutesBusy)
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding(16)
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
  }

  @Builder
  private CompactGameSizeRow() {
    Column({ space: 10 }) {
      Row() {
        Column({ space: 3 }) {
          Text('窄屏游戏画面')
            .fontSize(15)
            .fontColor('#A09080')
          Text('用于纯游戏 / 浮动面板布局，画面保持置顶居中')
            .fontSize(12)
            .fontColor('#3A4A55')
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        Text(`${this.compactGameSizePercent}%`)
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .fontColor('#90B0C0')
          .width(58)
          .textAlign(TextAlign.End)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Slider({
        value: this.compactGameSizePercent,
        min: GAME_SIZE_MIN_PERCENT,
        max: GAME_SIZE_MAX_PERCENT,
        step: GAME_SIZE_STEP_PERCENT,
      })
        .width('100%')
        .selectedColor('#6A9AB5')
        .trackColor('#1C2E3A')
        .blockColor('#90B0C0')
        .onChange((value: number) => { this.setCompactGameSizePercent(value); })
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
  }

  @Builder
  private ExpandedGameSizeRow() {
    Column({ space: 10 }) {
      Row() {
        Column({ space: 3 }) {
          Text('宽屏游戏画面')
            .fontSize(15)
            .fontColor('#A09080')
          Text('用于常规的游戏 + 底部面板布局')
            .fontSize(12)
            .fontColor('#3A4A55')
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        Text(`${this.expandedGameSizePercent}%`)
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .fontColor('#90B0C0')
          .width(58)
          .textAlign(TextAlign.End)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Slider({
        value: this.expandedGameSizePercent,
        min: GAME_SIZE_MIN_PERCENT,
        max: GAME_SIZE_MAX_PERCENT,
        step: GAME_SIZE_STEP_PERCENT,
      })
        .width('100%')
        .selectedColor('#6A9AB5')
        .trackColor('#1C2E3A')
        .blockColor('#90B0C0')
        .onChange((value: number) => { this.setExpandedGameSizePercent(value); })
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
  }

  @Builder
  private TriFoldGameSizeRow() {
    Column({ space: 10 }) {
      Row() {
        Column({ space: 3 }) {
          Text('三屏模式游戏画面')
            .fontSize(15)
            .fontColor('#A09080')
          Text('用于三折叠或平板的横向三栏布局，以及三折叠完全展开的全屏竖向布局')
            .fontSize(12)
            .fontColor('#3A4A55')
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        Text(`${this.triFoldGameSizePercent}%`)
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .fontColor('#90B0C0')
          .width(58)
          .textAlign(TextAlign.End)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Slider({
        value: this.triFoldGameSizePercent,
        min: GAME_SIZE_MIN_PERCENT,
        max: GAME_SIZE_MAX_PERCENT,
        step: GAME_SIZE_STEP_PERCENT,
      })
        .width('100%')
        .selectedColor('#6A9AB5')
        .trackColor('#1C2E3A')
        .blockColor('#90B0C0')
        .onChange((value: number) => { this.setTriFoldGameSizePercent(value); })
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
  }

  @Builder
  private ModeBtn(label: string, mode: AlertMode) {
    Button(label, { type: ButtonType.Normal })
      .fontSize(13)
      .fontWeight(FontWeight.Medium)
      .fontColor(this.alertMode === mode ? '#FFFFFF' : '#5A7A8A')
      .backgroundColor(this.alertMode === mode ? '#1A3A50' : '#0A1420')
      .border({ width: 1, color: this.alertMode === mode ? '#2A6A8A' : '#1C2E3A' })
      .borderRadius(8)
      .height(36)
      .layoutWeight(1)
      .onClick(() => { this.applyAlertMode(mode); })
  }

  @Builder
  private StatLine(label: string, value: string) {
    Row() {
      Text(label)
        .fontSize(13)
        .fontColor('#5A7A8A')
      Blank()
      Text(value)
        .fontSize(13)
        .fontColor('#90B0C0')
    }
    .width('100%')
    .height(24)
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  private DangerActionRow(label: string, desc: string, btnLabel: string, action: () => void) {
    Row() {
      Column({ space: 3 }) {
        Text(label)
          .fontSize(15)
          .fontColor('#A09080')
        Text(desc)
          .fontSize(12)
          .fontColor('#3A4A55')
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      this.ActionBtn(btnLabel, '#C0313A', action)
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
    .alignItems(VerticalAlign.Center)
  }

  build() {
    Column() {
      // ── Top bar ────────────────────────────────────────────────
      Row() {
        Button({ type: ButtonType.Normal }) {
          Text('‹ 返回')
            .fontSize(16)
            .fontColor('#6A9AB5')
        }
        .backgroundColor(Color.Transparent)
        .border({ width: 0 })
        .padding({ left: 0 })
        .onClick(() => { router.back(); })

        Blank()

        Text('设置')
          .fontSize(17)
          .fontWeight(FontWeight.Medium)
          .fontColor('#B0A090')

        Blank()

        // Spacer to balance title
        Text('‹ 返回')
          .fontSize(16)
          .fontColor(Color.Transparent)
          .enabled(false)
      }
      .width('100%')
      .height(52)
      .padding({ left: 12, right: 16 })
      .alignItems(VerticalAlign.Center)
      .backgroundColor('#080E18')
      .border({ width: { bottom: 1 }, color: '#121E2A' })

      // ── Scrollable content ─────────────────────────────────────
      Scroll() {
        Column({ space: 8 }) {
          SettingsSection({
            sectionId: 'reference', title: '游戏资料更新',
            summary: '版本与头像缓存'
          }) {
            ReferenceDataPanel()
          }

          SettingsSection({
            sectionId: 'game', title: '游戏配置',
            summary: this.configDirty ? '未保存' : '主页与 User Agent',
            warning: this.configDirty
          }) {
            Column({ space: 12 }) {
              Column({ space: 0 }) {
                this.FieldLabel('主页 URL')
                TextInput({ text: this.homeUrl, placeholder: HOME_URL })
                  .fontSize(13)
                  .fontColor('#90B0C0')
                  .caretColor('#6A9AB5')
                  .backgroundColor('#0C1822')
                  .border({ width: 1, color: this.configDirty ? '#2A4A60' : '#141E2A' })
                  .borderRadius(8)
                  .height(44)
                  .onChange((v) => {
                    this.homeUrl = v;
                    this.configDirty = true;
                  })
              }

              Column({ space: 0 }) {
                this.FieldLabel('User Agent')
                TextInput({ text: this.userAgent, placeholder: '留空使用默认 UA' })
                  .fontSize(11)
                  .fontColor('#90B0C0')
                  .caretColor('#6A9AB5')
                  .backgroundColor('#0C1822')
                  .border({ width: 1, color: this.configDirty ? '#2A4A60' : '#141E2A' })
                  .borderRadius(8)
                  .height(44)
                  .onChange((v) => {
                    this.userAgent = v;
                    this.configDirty = true;
                  })
              }

              Row({ space: 10 }) {
                this.ActionBtn('重置默认', '#5A7A8A', () => { void this.resetConfig(); })
                this.ActionBtn('保存配置', this.configDirty ? '#6A9AB5' : '#3A5060', () => { void this.saveConfig(); })
              }
            }
            .padding({ left: 16, right: 16, top: 14, bottom: 14 })
            .backgroundColor('#0C1420')
            .borderRadius(10)
            .border({ width: 1, color: '#15202C' })
            .width('100%')

            Text('配置更改需重新进入游戏后生效')
              .fontSize(11)
              .fontColor('#2A3A45')
              .padding({ left: 4, top: 4 })
          }

          SettingsSection({
            sectionId: 'account', title: '账号 / 自动填充',
            summary: this.accountDirty ? '未保存' : 'DMM 登录',
            warning: this.accountDirty, onCollapse: () => { this.showPassword = false; }
          }) {
            Column({ space: 12 }) {
              Column({ space: 0 }) {
                this.FieldLabel('用户名 / 邮箱')
                TextInput({ text: this.username, placeholder: 'DMM 账号' })
                  .fontSize(14)
                  .fontColor('#90B0C0')
                  .caretColor('#6A9AB5')
                  .backgroundColor('#0C1822')
                  .border({ width: 1, color: this.accountDirty ? '#2A4A60' : '#141E2A' })
                  .borderRadius(8)
                  .height(44)
                  .onChange((v) => {
                    this.username = v;
                    this.accountDirty = true;
                  })
              }

              Column({ space: 0 }) {
                Row() {
                  this.FieldLabel('密码')
                  Blank()
                  Text(this.showPassword ? '隐藏' : '显示')
                    .fontSize(12)
                    .fontColor('#3A5A6A')
                    .padding({ right: 4, bottom: 4 })
                    .onClick(() => { this.showPassword = !this.showPassword; })
                }
                .width('100%')

                TextInput({ text: this.password, placeholder: '••••••••' })
                  .type(this.showPassword ? InputType.Normal : InputType.Password)
                  .fontSize(14)
                  .fontColor('#90B0C0')
                  .caretColor('#6A9AB5')
                  .backgroundColor('#0C1822')
                  .border({ width: 1, color: this.accountDirty ? '#2A4A60' : '#141E2A' })
                  .borderRadius(8)
                  .height(44)
                  .onChange((v) => {
                    this.password = v;
                    this.accountDirty = true;
                  })
              }

              Row({ space: 10 }) {
                this.ActionBtn('清除账号', '#C0313A', () => { void this.clearAccount(); })
                this.ActionBtn('保存账号', this.accountDirty ? '#6A9AB5' : '#3A5060', () => { void this.saveAccount(); })
              }
            }
            .padding({ left: 16, right: 16, top: 14, bottom: 14 })
            .backgroundColor('#0C1420')
            .borderRadius(10)
            .border({ width: 1, color: '#15202C' })
            .width('100%')

            Text('进入 DMM 登录页面时将自动填充账号与密码')
              .fontSize(11)
              .fontColor('#2A3A45')
              .padding({ left: 4, top: 4 })
          }

          SettingsSection({
            sectionId: 'interface', title: '界面',
            summary: '侧栏、缩放与图标'
          }) {
            Column({ space: 8 }) {
              this.ToggleRow(
                '屏蔽网页快捷键',
                '拦截 F5、Ctrl+R、鼠标前进和后退侧键等，防止误刷新、跳转或缩放。仍可用游戏工具栏刷新。',
                this.blockWebShortcuts,
                (v: boolean) => {
                  this.blockWebShortcuts = v;
                  void kvSet(BLOCK_WEB_SHORTCUTS, v).catch(() => {
                    promptAction.showToast({ message: '快捷键设置仅本次生效，未能保存' });
                  });
                }
              )

              this.ToggleRow(
                '舰队状态侧边栏',
                '横屏时在游戏右侧显示舰队 HP / 损管 / 补给状态',
                this.showSidebar,
                (v: boolean) => {
                  this.showSidebar = v;            // 写入 AppStorage，WebHost 立即响应
                  void kvSet(APP_STORAGE_SHOW_SIDEBAR, v); // 持久化
                }
              )

              this.ToggleRow(
                '是否显示舰娘头像',
                '开启后优先显示可用头像，头像缺失或关闭时显示舰名',
                this.sidebarShowAvatar,
                (v: boolean) => { this.onSidebarShowAvatarToggle(v); }
              )

              this.ToggleRow(
                '战斗预测自动浮窗',
                '窄屏横屏出现战斗预测时自动打开浮动面板',
                this.autoBattlePreviewFloatOverlay,
                (v: boolean) => { this.onAutoBattlePreviewFloatOverlayToggle(v); }
              )

              this.CompactGameSizeRow()

              this.ExpandedGameSizeRow()

              this.TriFoldGameSizeRow()

              this.ToggleRow(
                '装备改修度图标',
                '在主面板装备图标右上角显示改修度（★1–★10）',
                this.panelShowKaisyuu,
                (v: boolean) => { this.onPanelShowKaisyuuToggle(v); }
              )

              this.ToggleRow(
                '航空机熟练度图标',
                '在主面板航空装备图标左下角显示熟练度',
                this.panelShowProficiency,
                (v: boolean) => { this.onPanelShowProficiencyToggle(v); }
              )
            }
            .width('100%')
          }

          SettingsSection({
            sectionId: 'battle', title: '战斗提醒',
            summary: '夜战、结算与大破'
          }) {
            Column({ space: 8 }) {
              this.ToggleRow(
                '夜战选择提醒',
                '夜战选择出现时震动 / 铃声提醒',
                this.yasenAlertEnabled,
                (v: boolean) => { this.onYasenToggle(v); }
              )

              this.ToggleRow(
                '战斗结算提醒',
                '战斗结算时显示结果并震动 / 铃声提醒',
                this.battleResultAlertEnabled,
                (v: boolean) => { this.onBattleResultToggle(v); }
              )

              this.ToggleRow(
                '大破进击警告',
                '进击/撤退选择出现时，若存在无损管大破舰则弹窗提示',
                this.advanceGuardEnabled,
                (v: boolean) => { this.onAdvanceGuardToggle(v); }
              )
            }
            .width('100%')
          }

          SettingsSection({
            sectionId: 'daily', title: '日常提醒',
            summary: '远征、入渠与计时'
          }) {
            Text('后台提醒暂由系统日历接管。请授权并保持系统日历通知开启；声音与振动由日历设置控制。')
              .fontSize(12).fontColor('#A8B9CC').padding({ left: 16, right: 16 })
            Row({ space: 12 }) {
              Text(this.calendarReminderStatus).fontSize(12).fontColor('#A8B9CC').layoutWeight(1)
              Button(this.calendarReminderBusy ? '登记中' : '授权日历并登记')
                .fontSize(12).enabled(!this.calendarReminderBusy)
                .onClick(() => { void this.authorizeCalendarReminders(); })
            }.width('100%').padding({ left: 16, right: 16, bottom: 8 })

            Column({ space: 8 }) {
              this.ToggleRow(
                '重要提醒（闹铃）',
                '以系统日历“重要事项”登记，支持闹铃级响铃；关闭则为普通日历通知',
                this.calendarImportant,
                (v: boolean) => { this.onCalendarImportantToggle(v); }
              )
              this.CalendarDurationRow()
              this.ToggleRow('明石维修 / 野埼给粮计时', '作为旗舰且满足条件时自动计时；到点日历提醒和一次 Toast',
                this.harborTimerEnabled, (v: boolean) => {
                  void getHarborReminderService().setEnabled(v).catch((error: Error) => { console.warn('[Setting] harbor timer:', String(error)); });
                })
              this.HarborReminderMinutesRow('repair')
              this.HarborReminderMinutesRow('supply')
              if (this.harborMinutesError) {
                Text(this.harborMinutesError).fontSize(12).fontColor('#FF9F43')
              }
              this.ToggleRow(
                '远征后台提醒',
                '归来前 1 分钟由系统日历提醒，关闭应用后仍可通知',
                this.expeditionReminderEnabled,
                (v: boolean) => { this.onExpeditionReminderToggle(v); }
              )
              Row({ space: 12 }) {
                Text(this.expeditionReminderStatus)
                  .fontSize(12)
                  .fontColor('#A8B9CC')
                  .layoutWeight(1)
                Button(this.expeditionReminderBusy ? '检查中' : '检查并重试')
                  .fontSize(12)
                  .enabled(this.expeditionReminderEnabled && !this.expeditionReminderBusy)
                  .onClick(() => { void this.retryExpeditionReminders(); })
              }
              .width('100%')
              .padding({ left: 16, right: 16, bottom: 8 })
              this.ToggleRow(
                '入渠完成提醒',
                '维修渠修理完成时震动 / 铃声提醒',
                this.repairAlertEnabled,
                (v: boolean) => { this.onRepairAlertToggle(v); }
              )
            }
            .width('100%')
          }

          SettingsSection({
            sectionId: 'schedule', title: '时间点提醒',
            summary: '演习、战果与 EO'
          }) {
            Column({ space: 8 }) {
              this.ToggleRow('演习刷新提醒', '仅登记今日；北京时间 01:45、13:45 通知，次日运行应用续登',
                this.practiceRefreshEnabled,
                (v: boolean) => { void this.onRefreshReminderToggle('practice', v); })
              this.ToggleRow('月度战果结算提醒', '提前 30 分钟；北京时间每月最后一天 20:30 通知',
                this.senkaRefreshEnabled,
                (v: boolean) => { void this.onRefreshReminderToggle('senka', v); })
              this.ToggleRow('月底 EO 勋章提醒', '提前 3 小时；北京时间每月最后一天 20:00 通知',
                this.eoRefreshEnabled,
                (v: boolean) => { void this.onRefreshReminderToggle('eo', v); })
            }
            .width('100%')
            .enabled(!this.refreshReminderBusy)
            Text('由系统日历提醒，不弹出应用 Toast。演习使用每日重复日程；月度提醒预登记未来 11 个月，打开应用时自动续期。')
              .fontSize(12)
              .fontColor('#A8B9CC')
              .padding({ left: 16, right: 16 })
            Row({ space: 12 }) {
              Text(this.refreshReminderStatus).fontSize(12).fontColor('#A8B9CC').layoutWeight(1)
              Button(this.refreshReminderBusy ? '检查中' : '检查并重试')
                .fontSize(12)
                .enabled(!this.refreshReminderBusy &&
                  (this.practiceRefreshEnabled || this.senkaRefreshEnabled || this.eoRefreshEnabled))
                .onClick(() => { void this.retryRefreshReminders(); })
            }
            .width('100%')
            .padding({ left: 16, right: 16, bottom: 8 })
          }

          SettingsSection({
            sectionId: 'toast', title: 'Toast 提示',
            summary: this.toastEnabled ? '已开启' : '已关闭'
          }) {
            Column({ space: 8 }) {
              this.ToggleRow(
                'Toast 总开关',
                '关闭后所有 Toast 弹出提示（战斗 / 远征 / 工厂等）均不显示',
                this.toastEnabled,
                (v: boolean) => { this.onToastToggle(v); }
              )

              this.ToggleRow(
                '开发结果提示',
                '装备开发后 Toast 显示开发出的装备名称',
                this.devResultToastEnabled,
                (v: boolean) => { this.onDevResultToastToggle(v); }
              )

              this.ToggleRow(
                '建造结果提示',
                '建造开始与完成领取时 Toast 显示舰娘名称',
                this.buildResultToastEnabled,
                (v: boolean) => { this.onBuildResultToastToggle(v); }
              )

              this.ToggleRow(
                '改修结果提示',
                '改修工厂改修后 Toast 显示成功 / 失败与 ★ 等级',
                this.remodelResultToastEnabled,
                (v: boolean) => { this.onRemodelResultToastToggle(v); }
              )

              this.ToggleRow(
                '近代化改修提示',
                '近代化改修后 Toast 显示各属性的本次上升值与剩余可增加值',
                this.powerupResultToastEnabled,
                (v: boolean) => { this.onPowerupResultToastToggle(v); }
              )
            }
            .width('100%')
          }

          SettingsSection({
            sectionId: 'alert-mode', title: '提醒方式',
            summary: this.alertMode === 'both' ? '震动和铃声' : (this.alertMode === 'ring' ? '仅铃声' : '仅震动')
          }) {
            Row({ space: 8 }) {
              this.ModeBtn('仅震动', 'vibrate')
              this.ModeBtn('仅铃声', 'ring')
              this.ModeBtn('震动+铃声', 'both')
            }
            .width('100%')
            .padding({ left: 16, right: 16, top: 14, bottom: 14 })
            .backgroundColor('#0C1420')
            .borderRadius(10)
            .border({ width: 1, color: '#15202C' })
          }

          SettingsSection({
            sectionId: 'ship-mods', title: '立绘魔改',
            summary: this.shipModsEnabled ? '已开启' : '已关闭'
          }) {
            Column({ space: 8 }) {
              this.ToggleRow(
                '开启立绘魔改',
                '优先使用本地自定义立绘；图片或开关变更后请刷新游戏',
                this.shipModsEnabled,
                (enabled: boolean) => { void this.onShipModsToggle(enabled); }
              )
              Button('添加与管理魔改图片')
                .onClick(() => { void router.pushUrl({ url: 'app/pages/ShipMods' }); })
            }.width('100%').enabled(!this.shipModsSaving)
          }

          SettingsSection({
            sectionId: 'cache', title: '资源缓存',
            summary: this.resourceCacheStatsRefreshing ? '统计中…' : this.resourceCacheSizeText
          }) {
            Column({ space: 8 }) {
              this.ToggleRow(
                '资源本地缓存',
                '缓存游戏图片资源；命中时从本地返回，失败时自动回源',
                this.resourceCacheEnabled,
                (v: boolean) => { this.onResourceCacheToggle(v); }
              )

              this.ToggleRow(
                '音频资源缓存',
                '实验功能：缓存 BGM / 音效；命中 Range 请求时返回本地分段数据',
                this.resourceCacheAudioEnabled,
                (v: boolean) => { this.onResourceCacheAudioToggle(v); }
              )

              Column({ space: 6 }) {
                this.StatLine('缓存文件', `${this.resourceCacheFileCount}`)
                this.StatLine('占用空间', this.resourceCacheSizeText)
                this.StatLine('本次会话', this.resourceCacheSessionText)
                this.StatLine('后台下载', this.resourceCachePendingText)
                Row() {
                  Blank()
                  this.ActionBtn(
                    this.resourceCacheStatsRefreshing ? '统计中' : '刷新统计',
                    this.resourceCacheStatsRefreshing ? '#3A5060' : '#6A9AB5',
                    () => { void this.refreshResourceCacheStats(); }
                  )
                }
                .width('100%')
                .height(42)
              }
              .width('100%')
              .padding({ left: 16, right: 16, top: 12, bottom: 12 })
              .backgroundColor('#0C1420')
              .borderRadius(10)
              .border({ width: 1, color: '#15202C' })
            }
            .width('100%')

            Text('图片资源默认支持；音频缓存需同时开启资源本地缓存和音频资源缓存')
              .fontSize(11)
              .fontColor('#2A3A45')
              .padding({ left: 4, top: 4 })
          }

          SettingsSection({
            sectionId: 'webview', title: 'WebView 注入',
            summary: '触控与渲染'
          }) {
            Column({ space: 8 }) {
              this.ToggleRow(
                'FPS 显示',
                '在游戏画面左上角叠加实时帧率计数器',
                this.injectFpsEnabled,
                (v: boolean) => { this.onInjectFpsToggle(v); }
              )

              this.ToggleRow(
                '触摸事件补丁',
                '修正部分设备上触摸坐标偏移问题',
                this.injectTouchPatch,
                (v: boolean) => { this.onInjectTouchPatchToggle(v); }
              )

              this.ToggleRow(
                '触摸悬停支持',
                '触摸并滑动时模拟鼠标悬停，用于展开装备分类和改修入口',
                this.injectTouchHover,
                (v: boolean) => { this.onInjectTouchHoverToggle(v); }
              )

              this.ToggleRow(
                '双指滚轮支持',
                '双指上下划动时模拟鼠标滚轮，用于游戏内换页',
                this.injectTouchWheel,
                (v: boolean) => { this.onInjectTouchWheelToggle(v); }
              )

              this.PercentSliderRow(
                '双指滚轮灵敏度',
                '调整双指划动转换为鼠标滚轮的幅度',
                this.touchWheelSensitivityPercent,
                (v: number) => { this.onTouchWheelSensitivityChange(v); }
              )

              this.ToggleRow(
                'Ticker RAF 优化',
                '将 Pixi Ticker 驱动切换为 requestAnimationFrame，降低后台 CPU 占用',
                this.injectTickerRaf,
                (v: boolean) => { this.onInjectTickerRafToggle(v); }
              )

              this.ToggleRow(
                'Pixi 渲染补丁',
                '应用 Pixi.js 渲染兼容性补丁（仅在画面异常时启用）',
                this.injectPixiPatch,
                (v: boolean) => { this.onInjectPixiPatchToggle(v); }
              )
            }
            .width('100%')

            Text('注入功能更改在下次进入游戏页面时生效')
              .fontSize(11)
              .fontColor('#2A3A45')
              .padding({ left: 4, top: 4 })
          }

          SettingsSection({
            sectionId: 'cleanup', title: '数据清理',
            summary: '会话与缓存'
          }) {
            Column({ space: 8 }) {
              this.DangerActionRow(
                '清除 Cookies',
                '注销所有网站会话，下次需重新登录',
                '立即清除',
                () => { this.doClearCookies(); }
              )

              this.DangerActionRow(
                '清除缓存',
                '清理页面缓存文件，下次进入游戏时执行',
                '标记清除',
                () => { void this.doClearCache(); }
              )

              this.DangerActionRow(
                '清除资源缓存',
                '清理游戏图片和音频，不影响游戏资料更新或 Cookies',
                '立即清除',
                () => { void this.doClearResourceCache(); }
              )
            }
            .width('100%')
          }
        }
        .padding({ left: 16, right: 16, top: 12, bottom: 40 })
        .width('100%')
        .alignItems(HorizontalAlign.Start)
      }
      .scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.Spring)
      .layoutWeight(1)
      .width('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#080E18')
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  }
}
