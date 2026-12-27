import {
  checkReferenceNow, clearAvatarCache, observeReferenceData, referenceActivity, referenceFailed, referenceFeedback,
  referenceStatus, ReferenceStatus, SessionStatus, resumeReference, rollbackReference, setReferenceAutoUpdate,
} from '../../../features/referenceData';
import { referenceChannel, GroupName } from '../../../features/referenceData/manifest';
import { hasBundledAvatars } from '../../../features/game/shipAvatar';
import SettingsSection from './SettingsSection';

function formatTime(time: number): string {
  if (!time) return '尚未检查';
  const d = new Date(time);
  const pad = (n: number): string => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

@Component
export default struct ReferenceDataPanel {
  @State private info: ReferenceStatus | null = null;
  @State private activity: string = '';
  @State private message: string = '';
  @State private failed: boolean = false;
  @State private automatic: boolean = true;
  private unsubscribe: (() => void) | null = null;
  private generation: number = 0;

  aboutToAppear(): void {
    this.unsubscribe = observeReferenceData(() => { void this.sync(); });
    void this.sync();
  }

  aboutToDisappear(): void {
    this.generation++;
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private async sync(): Promise<void> {
    const generation = ++this.generation;
    this.activity = referenceActivity();
    if (this.activity) return;
    this.activity = '正在读取资料…';
    try {
      const info = await referenceStatus();
      if (generation !== this.generation) return;
      this.info = info;
      this.automatic = info.automatic;
      this.message = referenceFeedback();
      this.failed = referenceFailed();
    } catch (_) {
      if (generation !== this.generation) return;
      this.info = null;
      this.failed = true;
      this.message = '无法读取资料状态';
    } finally {
      if (generation === this.generation) this.activity = '';
    }
  }

  private switchHint(group: GroupName): string {
    if (group === 'avatars') {
      return this.automatic ? '侧栏按需下载头像，已缓存的图片可离线使用。' : '自动更新已关闭，仅使用缓存，缺少头像时显示舰名。';
    }
    if (group === 'routes') return '重新打开航线页后切换，不影响已选地图。';
    if (group === 'expeditions') return '远征条件在重启应用后切换。';
    if (group === 'equipment') return '装备分类在重启应用后切换。';
    if (group === 'equipmentDisplay') return '重新打开装备或改修页后切换显示分组。';
    if (group === 'openingAsw') return '先制反潜名单在重启应用后切换。';
    if (group === 'aaciShips') return '对空 CI 名单在重启应用后切换。';
    if (group === 'aaciParameters') return '对空 CI 参数在重启应用后切换。';
    if (group === 'specialAttacks') return '特殊攻击编成在重启应用后切换。';
    if (group === 'losBranches') return '索敌分歧在重启应用后切换。';
    if (group === 'transportPoints') return '运输量 TP 在重启应用后切换。';
    if (group === 'damageScenarios') return '战斗场景在重启应用后切换。';
    if (group === 'routeConfig') return '航线配置在重启应用后切换。';
    if (group === 'quests') return '任务资料在重启应用后切换，条件变化的目标将重新计数。';
    return '收藏不受影响。';
  }

  private async switchSource(info: ReferenceStatus, group: GroupName = 'remodel'): Promise<void> {
    if (this.activity) return;
    const source = group === 'remodel' ? info : this.sessionInfo(group);
    const meta = source.meta;
    const revision = source.revision;
    if (meta.canResume) {
      await resumeReference(meta.skippedRevision, group);
      return;
    }
    const previous = meta.previousRevision;
    const target = previous ? referenceChannel().label + ' r' + previous :
      (group === 'avatars' && !hasBundledAvatars ? '舰名显示' : '随包资料');
    try {
      const result = await this.getUIContext().getPromptAction().showDialog({
        title: '切换到' + (previous ? ' ' : '') + target + '？',
        message: `将跳过 r${revision}，直到你手动恢复或有更高版本。` +
          this.switchHint(group),
        buttons: [{ text: '取消', color: '#8095A8' }, { text: '确认切换', color: '#E0AD7A' }],
      });
      if (result.index === 1 && this.unsubscribe && !this.activity) {
        await rollbackReference(revision, previous, group);
      }
    } catch (_) {
      // Dismissing the confirmation leaves the active snapshot unchanged.
    }
  }

  @Builder
  private Detail(label: string, value: () => string) {
    Row({ space: 8 }) {
      Text(label).fontSize(13).fontColor('#809AAE')
      Text(value()).layoutWeight(1).textAlign(TextAlign.End).fontSize(13).fontColor('#B0C6D5')
    }.width('100%')
  }

  private sessionInfo(group: GroupName): SessionStatus {
    if (group === 'remodel') {
      const data = this.info!;
      return { source: data.source, count: data.count, version: data.date,
        revision: data.revision, next: '', meta: data.meta };
    }
    if (group === 'avatars') return this.info!.avatars;
    if (group === 'routes') return this.info!.routes;
    if (group === 'equipmentDisplay') return this.info!.equipmentDisplay;
    if (group === 'openingAsw') return this.info!.openingAsw;
    if (group === 'aaciShips') return this.info!.aaciShips;
    if (group === 'aaciParameters') return this.info!.aaciParameters;
    if (group === 'specialAttacks') return this.info!.specialAttacks;
    if (group === 'losBranches') return this.info!.losBranches;
    if (group === 'transportPoints') return this.info!.transportPoints;
    if (group === 'damageScenarios') return this.info!.damageScenarios;
    if (group === 'routeConfig') return this.info!.routeConfig;
    if (group === 'expeditions') return this.info!.expeditions;
    return group === 'quests' ? this.info!.quests : this.info!.equipment;
  }

  private sessionDescription(group: GroupName, title: string): string {
    const info = this.sessionInfo(group);
    if (group === 'avatars') {
      if (info.version) return `${info.count} 个舰娘 ID  ·  索引 v${info.version}`;
      return hasBundledAvatars ? '使用应用内置头像' : '暂无头像索引，侧栏显示舰名';
    }
    if (!info.version) return '未能读取' + title;
    switch (group) {
      case 'remodel': return `${info.count} 条  ·  ${info.version}`;
      case 'quests': return `${info.count} 个任务  ·  ${this.info!.quests.formations} 个编成方案`;
      case 'routes': return `${info.count} 张地图  ·  采样截至 ${info.version}`;
      case 'equipment': return `${info.count} 个分类  ·  规则 v${info.version}`;
      case 'expeditions': return `${info.count} 项远征  ·  规则 v${info.version}`;
      case 'equipmentDisplay': return `${info.count} 个分组  ·  v${info.version}`;
      case 'openingAsw':
      case 'aaciShips': return `${info.count} 个舰娘 ID  ·  v${info.version}`;
      case 'aaciParameters': return `${info.count} 种对空 CI  ·  v${info.version}`;
      case 'specialAttacks': return `${info.count} 种特殊攻击  ·  v${info.version}`;
      case 'losBranches': return `${info.count} 个分歧点  ·  v${info.version}`;
      case 'transportPoints': return `${info.count} 条映射  ·  v${info.version}`;
      default: return `${info.count} 条规则  ·  v${info.version}`;
    }
  }

  private groupNotice(group: GroupName): string {
    const row = this.sessionInfo(group);
    if (row.meta.pendingRevision) return '待重试';
    if (row.source === '不可用') return '不可用';
    if (row.next) return '重启生效';
    if (row.meta.skippedRevision) return '已跳过';
    if (group === 'remodel' && this.info!.expiresAt && this.info!.expiresAt <= Date.now()) return '已过期';
    return '';
  }

  private groupSummary(group: GroupName): string {
    const notice = this.groupNotice(group);
    const source = this.sessionInfo(group).source;
    return notice && !source.includes(notice) ? notice + ' · ' + source : source;
  }

  private switchLabel(group: GroupName, title: string): string {
    const meta = this.sessionInfo(group).meta;
    if (meta.canResume) return '恢复' + title + ' r' + meta.skippedRevision;
    if (meta.previousRevision) return '回退' + title + '到 r' + meta.previousRevision;
    return group === 'avatars' && !hasBundledAvatars ? '仅显示舰名' : '使用随包' + title;
  }

  @Builder
  private AvatarUsage() {
    Row({ space: 8 }) {
      Text(this.info!.avatarUsage ?
        `已缓存 ${this.info!.avatarUsage!.files} 张 · ${(this.info!.avatarUsage!.bytes / 1024 / 1024).toFixed(2)} MiB` :
        '缓存大小暂不可用')
        .fontSize(12).fontColor('#8BA5B6').layoutWeight(1)
      Button('清理头像缓存', { type: ButtonType.Normal })
        .id('reference-avatars-clear')
        .fontSize(13).height(34).fontColor('#A3BACB').backgroundColor('#132933').borderRadius(8)
        .enabled(!this.activity && this.info!.avatarUsage?.files !== 0)
        .onClick(() => { void clearAvatarCache(); })
    }.width('100%')
  }

  @Builder
  private SessionGroup(group: GroupName, title: string) {
    Divider().color('#1C3348')
    SettingsSection({
      sectionId: 'reference-' + group, title: title, compact: true,
      summary: this.groupSummary(group), warning: this.groupNotice(group).length > 0
    }) {
      Column({ space: 8 }) {
        Text(this.sessionDescription(group, title)).width('100%').fontSize(13).fontColor('#9DB6C5')
        if (group === 'remodel') {
          this.Detail('上次成功检查', () => formatTime(this.info!.meta.checkedAt))
          if (this.info!.expiresAt) {
            this.Detail('清单有效期至', () => formatTime(this.info!.expiresAt))
          }
        }
        if (group === 'quests' && this.info!.quests.version) {
          this.Detail('任务目标版本', () => this.info!.quests.version)
        }
        if (group === 'avatars') {
          this.AvatarUsage()
        }
        if (this.sessionInfo(group).next) {
          this.Detail('下次启动生效', () => this.sessionInfo(group).next)
        }
        if (this.sessionInfo(group).meta.skippedRevision) {
          this.Detail('已跳过', () => referenceChannel().label + ' r' + this.sessionInfo(group).meta.skippedRevision)
        }
        if (this.sessionInfo(group).meta.pendingRevision) {
          this.Detail('下载待重试', () => referenceChannel().label + ' r' + this.sessionInfo(group).meta.pendingRevision)
        }
        if (this.sessionInfo(group).meta.canResume ||
          (this.sessionInfo(group).revision && !this.sessionInfo(group).meta.skippedRevision)) {
          Button(this.switchLabel(group, title), { type: ButtonType.Normal })
            .id(group === 'remodel' ? 'reference-switch' :
              (group === 'quests' ? 'reference-quest-switch' : 'reference-' + group + '-switch'))
            .width('100%').height(38).borderRadius(8)
            .fontSize(14).fontColor('#A3BACB').backgroundColor('#0E1820')
            .border({ width: 1, color: '#284459' }).enabled(!this.activity)
            .onClick(() => { if (this.info) void this.switchSource(this.info, group); })
        }
      }.width('100%')
    }
  }

  @Builder
  private Content() {
    Row({ space: 10 }) {
      Text('自动更新').fontSize(15).fontColor('#C1CED7').layoutWeight(1)
      Toggle({ type: ToggleType.Switch, isOn: this.automatic })
        .id('reference-auto')
        .accessibilityText('游戏资料自动更新')
        .selectedColor('#6A9AB5')
        .switchPointColor('#FFFFFF')
        .enabled(!this.activity)
        .onChange((enabled: boolean) => {
          if (this.activity || enabled === this.automatic) return;
          this.automatic = enabled;
          void setReferenceAutoUpdate(enabled);
        })
      Button('立即检查', { type: ButtonType.Normal })
        .id('reference-check')
        .height(38).borderRadius(8)
        .fontSize(14).fontColor('#D6EBF5').backgroundColor('#234661')
        .enabled(!this.activity)
        .onClick(() => { void checkReferenceNow(); })
    }.width('100%')
    Text(referenceChannel().label + (this.automatic ? ' · 通常每 6 小时检查一次' : ' · 自动更新已关闭，可手动检查资料'))
      .width('100%').fontSize(12).fontColor('#809AAE').margin({ top: 6, bottom: 12 })
    if (this.message || this.activity) {
      Text(this.activity || this.message)
        .fontSize(12).fontColor(this.failed && !this.activity ? '#E0AD7A' : '#91B9CD')
        .width('100%').margin({ bottom: 12 })
    }
    this.SessionGroup('remodel', '改修资料')
    this.SessionGroup('quests', '任务资料')
    this.SessionGroup('equipment', '装备分类')
    this.SessionGroup('equipmentDisplay', '装备显示分组')
    this.SessionGroup('openingAsw', '先制反潜名单')
    this.SessionGroup('aaciShips', '对空 CI 名单')
    this.SessionGroup('aaciParameters', '对空 CI 参数')
    this.SessionGroup('specialAttacks', '特殊攻击编成')
    this.SessionGroup('losBranches', '索敌分歧')
    this.SessionGroup('transportPoints', '运输量 TP')
    this.SessionGroup('damageScenarios', '战斗场景')
    this.SessionGroup('routeConfig', '航线配置')
    this.SessionGroup('expeditions', '远征条件')
    this.SessionGroup('routes', '航线资料')
    this.SessionGroup('avatars', '舰娘头像')
  }

  build() {
    Column() {
      if (this.info) {
        this.Content()
      } else {
        Text(this.activity || this.message).fontSize(13).fontColor('#91B9CD')
        if (!this.activity) {
          Button('重试').margin({ top: 12 }).onClick(() => { void this.sync(); })
        }
      }
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: 12, bottom: this.info ? 2 : 12 })
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
  }
}
