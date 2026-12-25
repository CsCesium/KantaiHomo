import {
  checkReferenceNow, clearAvatarCache, observeReferenceData, referenceActivity, referenceFailed, referenceFeedback,
  referenceStatus, ReferenceStatus, SessionStatus, resumeReference, rollbackReference, setReferenceAutoUpdate,
} from '../../../features/referenceData';
import type { GroupName } from '../../../features/referenceData/manifest';
import { hasBundledAvatars } from '../../../features/game/shipAvatar';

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
    if (group === 'avatars') return '没有可用头像时，侧栏会显示舰名。';
    if (group === 'routes') return '重新打开航线页后切换，不影响已选地图。';
    if (group === 'expeditions') return '远征条件在重启应用后切换。';
    if (group === 'equipment') return '装备分类在重启应用后切换。';
    if (group === 'equipmentDisplay') return '重新打开装备或改修页后切换显示分组。';
    if (group === 'openingAsw') return '先制反潜名单在重启应用后切换。';
    if (group === 'aaciShips') return '对空 CI 名单在重启应用后切换。';
    if (group === 'aaciParameters') return '对空 CI 参数在重启应用后切换。';
    if (group === 'specialAttacks') return '特殊攻击编成在重启应用后切换。';
    if (group === 'losBranches') return '索敌分歧在重启应用后切换。';
    if (group === 'transportPoints') return '运输量 TP在重启应用后切换。';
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
    const target = previous ? 'Beta r' + previous :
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
    Row() {
      Text(label).fontSize(13).fontColor('#809AAE')
      Blank()
      Text(value()).fontSize(13).fontColor('#B0C6D5')
    }.width('100%')
  }

  private sessionInfo(group: GroupName): SessionStatus {
    if (group === 'avatars') return this.info!.avatars;
    if (group === 'routes') return this.info!.routes;
    if (group === 'equipmentDisplay') return this.info!.equipmentDisplay;
    if (group === 'openingAsw') return this.info!.openingAsw;
    if (group === 'aaciShips') return this.info!.aaciShips;
    if (group === 'aaciParameters') return this.info!.aaciParameters;
    if (group === 'specialAttacks') return this.info!.specialAttacks;
    if (group === 'losBranches') return this.info!.losBranches;
    if (group === 'transportPoints') return this.info!.transportPoints;
    if (group === 'expeditions') return this.info!.expeditions;
    return group === 'quests' ? this.info!.quests : this.info!.equipment;
  }

  @Builder
  private SessionGroup(group: GroupName, title: string) {
    Row({ space: 10 }) {
      Column({ space: 4 }) {
        Text(title).fontSize(16).fontWeight(FontWeight.Medium).fontColor('#D3C3AC')
        Text(group === 'avatars' ? (this.info!.avatars.version ?
          `${this.info!.avatars.count} 个舰娘 ID  ·  索引 v${this.info!.avatars.version}` :
          (hasBundledAvatars ? '使用应用内置头像' : '精简测试包 · 无可用索引时显示舰名')) :
          group === 'routes' ? `${this.info!.routes.count} 张地图  ·  采样截至 ${this.info!.routes.version}` :
          group === 'openingAsw' ? (this.info!.openingAsw.version ?
            `${this.info!.openingAsw.count} 个舰娘 ID  ·  v${this.info!.openingAsw.version}` : '未能读取先制反潜名单') :
          group === 'aaciShips' ? (this.info!.aaciShips.version ?
            `${this.info!.aaciShips.count} 个舰娘 ID  ·  v${this.info!.aaciShips.version}` : '未能读取对空 CI 名单') :
          group === 'aaciParameters' ? (this.info!.aaciParameters.version ?
            `${this.info!.aaciParameters.count} 种对空 CI  ·  v${this.info!.aaciParameters.version}` : '未能读取对空 CI 参数') :
          group === 'specialAttacks' ? (this.info!.specialAttacks.version ?
            `${this.info!.specialAttacks.count} 种特殊攻击  ·  v${this.info!.specialAttacks.version}` : '未能读取特殊攻击编成') :
          group === 'losBranches' ? (this.info!.losBranches.version ?
            `${this.info!.losBranches.count} 个分歧点  ·  v${this.info!.losBranches.version}` : '未能读取索敌分歧') :
          group === 'transportPoints' ? (this.info!.transportPoints.version ?
            `${this.info!.transportPoints.count} 条映射  ·  v${this.info!.transportPoints.version}` : '未能读取运输量 TP') :
          group === 'equipmentDisplay' ? (this.info!.equipmentDisplay.version ?
            `${this.info!.equipmentDisplay.count} 个分组  ·  v${this.info!.equipmentDisplay.version}` : '未能读取显示分组') :
          group === 'quests' ?
          `${this.info!.quests.count} 个任务  ·  ${this.info!.quests.formations} 个编成方案` :
          group === 'expeditions' ? `${this.info!.expeditions.count} 项远征  ·  规则 v${this.info!.expeditions.version}` :
          `${this.info!.equipment.count} 个分类  ·  规则 v${this.info!.equipment.version}`)
          .fontSize(12).fontColor('#8BA5B6')
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      Text(this.sessionInfo(group).source).fontSize(12).fontColor('#86CAC1')
        .backgroundColor('#132933').borderRadius(6)
        .padding({ left: 9, right: 9, top: 5, bottom: 5 })
    }.width('100%')
    if (group === 'quests') {
      this.Detail('任务目标版本', () => this.info!.quests.version)
    }
    if (this.sessionInfo(group).next) {
      this.Detail('下次启动生效', () => this.sessionInfo(group).next)
    }
    if (this.sessionInfo(group).meta.skippedRevision) {
      this.Detail('已跳过', () => 'Beta r' + this.sessionInfo(group).meta.skippedRevision)
    }
    if (this.sessionInfo(group).meta.pendingRevision) {
      this.Detail('下载待重试', () => 'Beta r' + this.sessionInfo(group).meta.pendingRevision)
    }
    if (this.sessionInfo(group).meta.canResume ||
      (this.sessionInfo(group).revision && !this.sessionInfo(group).meta.skippedRevision)) {
      Button(this.sessionInfo(group).meta.canResume ? '恢复' + title + ' r' + this.sessionInfo(group).meta.skippedRevision :
        (this.sessionInfo(group).meta.previousRevision ? '回退' + title + '到 r' + this.sessionInfo(group).meta.previousRevision :
          (group === 'avatars' && !hasBundledAvatars ? '仅显示舰名' : '使用随包' + title)), { type: ButtonType.Normal })
        .id(group === 'quests' ? 'reference-quest-switch' : 'reference-' + group + '-switch')
        .width('100%').height(38).borderRadius(8)
        .fontSize(14).fontColor('#A3BACB').backgroundColor('#0E1820')
        .border({ width: 1, color: '#284459' }).enabled(!this.activity)
        .onClick(() => { if (this.info) void this.switchSource(this.info, group); })
    }
  }

  @Builder
  private Content() {
    Row({ space: 10 }) {
      Column({ space: 4 }) {
        Text('改修资料').fontSize(16).fontWeight(FontWeight.Medium).fontColor('#D3C3AC')
        Text(`${this.info!.count} 条  ·  ${this.info!.date}`).fontSize(12).fontColor('#8BA5B6')
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      Text(this.info!.source)
        .fontSize(12)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.info!.meta.skippedRevision || (this.info!.expiresAt && this.info!.expiresAt <= Date.now())
          ? '#E0AD7A' : '#86CAC1')
        .backgroundColor('#132933')
        .borderRadius(6)
        .padding({ left: 9, right: 9, top: 5, bottom: 5 })
    }.width('100%')
    Divider().color('#1C3348')
    this.SessionGroup('quests', '任务资料')
    Divider().color('#1C3348')
    this.SessionGroup('equipment', '装备分类')
    Divider().color('#1C3348')
    this.SessionGroup('equipmentDisplay', '装备显示分组')
    Divider().color('#1C3348')
    this.SessionGroup('openingAsw', '先制反潜名单')
    Divider().color('#1C3348')
    this.SessionGroup('aaciShips', '对空 CI 名单')
    this.SessionGroup('aaciParameters', '对空 CI 参数')
    this.SessionGroup('specialAttacks', '特殊攻击编成')
    this.SessionGroup('losBranches', '索敌分歧')
    this.SessionGroup('transportPoints', '运输量 TP')
    Divider().color('#1C3348')
    this.SessionGroup('expeditions', '远征条件')
    Divider().color('#1C3348')
    this.SessionGroup('routes', '航线资料')
    Divider().color('#1C3348')
    this.SessionGroup('avatars', '舰娘头像')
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
    Divider().color('#1C3348')
    Row({ space: 12 }) {
      Column({ space: 4 }) {
        Text('自动更新').fontSize(15).fontColor('#C1CED7')
        Text(this.automatic ? '通常间隔 6 小时检查，侧栏头像按需下载' : '可手动检查资料，头像仅读取本地文件')
          .fontSize(12).fontColor('#809AAE')
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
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
    }.width('100%')
    this.Detail('改修上次成功检查', () => formatTime(this.info!.meta.checkedAt))
    if (this.info!.expiresAt) {
      this.Detail('改修清单有效期至', () => formatTime(this.info!.expiresAt))
    }
    if (this.info!.meta.skippedRevision) {
      this.Detail('改修已跳过', () => 'Beta r' + this.info!.meta.skippedRevision)
    }
    if (this.info!.meta.pendingRevision) {
      this.Detail('改修待生效', () => 'Beta r' + this.info!.meta.pendingRevision + ' · 需重试')
    }
    if (this.message || this.activity) {
      Text(this.activity || this.message)
        .fontSize(12).fontColor(this.failed && !this.activity ? '#E0AD7A' : '#91B9CD')
        .width('100%')
    }
    Row({ space: 10 }) {
      Button('立即检查', { type: ButtonType.Normal })
        .id('reference-check')
        .layoutWeight(1).height(42).borderRadius(8)
        .fontSize(14).fontColor('#D6EBF5').backgroundColor('#234661')
        .onClick(() => { void checkReferenceNow(); })
      if (this.info!.meta.canResume || (this.info!.revision && !this.info!.meta.skippedRevision)) {
        Button(this.info!.meta.canResume ? '恢复 r' + this.info!.meta.skippedRevision :
          (this.info!.meta.previousRevision ? '改修回退到 r' + this.info!.meta.previousRevision : '使用随包改修资料'),
          { type: ButtonType.Normal })
          .id('reference-switch')
          .layoutWeight(1).height(42).borderRadius(8)
          .fontSize(14).fontColor('#A3BACB').backgroundColor('#0E1820')
          .border({ width: 1, color: '#284459' })
          .onClick(() => { if (this.info) void this.switchSource(this.info); })
      }
    }.width('100%').enabled(!this.activity)
  }

  build() {
    Column({ space: 12 }) {
      if (this.info) {
        this.Content()
      } else {
        Text(this.activity || this.message).fontSize(13).fontColor('#91B9CD')
        if (!this.activity) {
          Button('重试').onClick(() => { void this.sync(); })
        }
      }
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#0C1420')
    .borderRadius(10)
    .border({ width: 1, color: '#15202C' })
  }
}
