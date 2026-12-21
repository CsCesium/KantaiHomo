import { QuestSnapshot, subscribeGameState } from '../../../../../features/state';
import { normalizeQuestText } from '../../../../../domain/models/normalizer/quest';
import { firstFleetSatisfiesQuest, initializeQuestTracking, inventorySatisfiesQuest, questProgress, setQuestGoalCount,
  subscribeQuestTracking } from '../../../../../features/quests/service';
import { QuestGoalProgress, QuestProgressView } from '../../../../../features/quests/types';
import {
  PanelColors,
  PanelDimens,
  questCategoryStyle,
  questCategoryPriority,
  questResetTypeLabel,
  questProgressLabel,
} from '../../../../../features/panel/panelConfig';

const QUEST_STATE_ACTIVE = 2;

function questRowKey(quest: QuestSnapshot): string {
  return `quest-${quest.questId}-${quest.state}-${quest.progress ?? 0}-${quest.updatedAt}-${quest.capturedAt}`;
}

@ComponentV2
export default struct QuestPanel {
  @Param quests: QuestSnapshot[] = [];
  @Param compact: boolean = false;
  @Param includeCompleted: boolean = false;
  @Local revision: number = 0;
  @Local detailVisible: boolean = false;
  @Local detailQuest: QuestSnapshot | null = null;
  @Local detailProgress: QuestProgressView | null = null;
  @Local detailReady: boolean = false;
  @Local editing: QuestGoalProgress | null = null;
  @Local draft: string = '';
  @Local saveMessage: string = '';
  @Local saving: boolean = false;
  private unsubscribeState: (() => void) | null = null;
  private unsubscribeTracking: (() => void) | null = null;
  private resetTimer: number = -1;

  aboutToAppear(): void {
    this.unsubscribeState = subscribeGameState((changeType) => {
      if (changeType === 'ships' || changeType === 'decks' || changeType === 'lbas' || changeType === 'all') {
        this.revision++;
        if (this.detailVisible && this.detailQuest) this.detailReady = this.ready(this.detailQuest);
      }
    });
    this.unsubscribeTracking = subscribeQuestTracking(() => {
      this.revision++;
      if (this.detailVisible && this.detailQuest) {
        this.detailProgress = questProgress(this.detailQuest.questId);
        this.detailReady = this.ready(this.detailQuest);
      }
    });
    void initializeQuestTracking().catch((error: Error) => { console.warn('[QuestPanel]', String(error)); });
    this.resetTimer = setInterval(() => {
      void initializeQuestTracking().catch((error: Error) => { console.warn('[QuestPanel]', String(error)); });
    }, 60000);
  }

  aboutToDisappear(): void {
    this.detailVisible = false;
    this.unsubscribeState?.(); this.unsubscribeState = null;
    this.unsubscribeTracking?.(); this.unsubscribeTracking = null;
    if (this.resetTimer !== -1) clearInterval(this.resetTimer);
    this.resetTimer = -1;
  }

  private ready(quest: QuestSnapshot): boolean {
    return quest.state === QUEST_STATE_ACTIVE && (quest.category === 6 ?
      inventorySatisfiesQuest(quest) : firstFleetSatisfiesQuest(quest.questId));
  }

  private progressLabel(quest: QuestSnapshot): string {
    if (quest.state === 3) return questProgressLabel(quest.progress, quest.state);
    return questProgress(quest.questId)?.label ?? questProgressLabel(quest.progress, quest.state);
  }

  private progressColor(quest: QuestSnapshot): string {
    return quest.state === 3 || questProgress(quest.questId)?.anySatisfied ?
      PanelColors.questSatisfied : PanelColors.stat;
  }

  private visibleQuests(): QuestSnapshot[] {
    return this.quests.filter((q: QuestSnapshot) => q.state === QUEST_STATE_ACTIVE ||
      (this.includeCompleted && q.state === 3))
      .sort((a: QuestSnapshot, b: QuestSnapshot) =>
        questCategoryPriority(a.category) - questCategoryPriority(b.category));
  }

  private categoryWidth(): number {
    return this.compact ? 38 : PanelDimens.avatarW;
  }

  private periodWidth(): number {
    return this.compact ? 40 : 72;
  }

  private progressWidth(): number {
    return this.compact ? 66 : 80;
  }

  private rowHeight(): number {
    return this.compact ? PanelDimens.rowCompH + 8 : PanelDimens.rowH;
  }

  private titleFontSize(): number {
    return this.compact ? PanelDimens.fontSm : PanelDimens.fontMd;
  }

  private progressFontSize(): number {
    return this.compact ? PanelDimens.fontSm : PanelDimens.fontMd;
  }

  private emptyTitleFontSize(): number {
    return this.compact ? PanelDimens.fontSm : PanelDimens.fontMd;
  }

  private showQuestDetail(quest: QuestSnapshot): void {
    this.editing = null;
    this.saveMessage = '';
    this.detailProgress = questProgress(quest.questId);
    this.detailReady = this.ready(quest);
    this.detailQuest = quest;
    this.detailVisible = true;
  }

  private validDraft(): boolean {
    return this.editing !== null && /^\d+$/.test(this.draft) && Number(this.draft) <= this.editing.required;
  }

  private async saveGoal(): Promise<void> {
    if (!this.detailQuest || !this.editing || this.saving || !this.validDraft()) return;
    const goal = this.editing;
    this.saving = true;
    try {
      const ok = await setQuestGoalCount(this.detailQuest.questId, goal, Number(this.draft));
      if (this.editing === goal) {
        this.editing = null;
        this.saveMessage = ok ? '' : '任务进度已变化，请重新选择要修改的计数。';
      }
    } catch (error) {
      this.saveMessage = '保存失败，请重新打开任务核对计数。';
    } finally {
      this.saving = false;
    }
  }

  @Builder private CountEditor(goal: QuestGoalProgress): void {
    Column({ space: 8 }) {
      Row({ space: 8 }) {
        Button() {
          Text('−').fontSize(20).fontColor(PanelColors.txtPrimary)
        }.width(36).height(36).padding(0).backgroundColor(PanelColors.bgInfoOn)
          .accessibilityText('减少计数')
          .onClick(() => { this.draft = String(Math.max(0, Number(this.draft) - 1)); })
        TextInput({ text: this.draft, placeholder: '0' })
          .type(InputType.Number).textAlign(TextAlign.Center).fontColor(PanelColors.txtPrimary)
          .backgroundColor(PanelColors.bgInfoOn).height(36).layoutWeight(1)
          .onChange((value: string) => { this.draft = value; })
          .onSubmit(() => { void this.saveGoal(); })
        Button() {
          Text('+').fontSize(20).fontColor(PanelColors.txtPrimary)
        }.width(36).height(36).padding(0).backgroundColor(PanelColors.bgInfoOn)
          .accessibilityText('增加计数')
          .onClick(() => { this.draft = String(Math.min(goal.required, Number(this.draft) + 1)); })
      }
      Row({ space: 6 }) {
        Text(`本地计数 0–${goal.required}`).fontSize(12).layoutWeight(1)
          .fontColor(this.validDraft() ? PanelColors.txtSub : '#FFAA80')
        Button('取消').height(32).fontSize(13).backgroundColor(PanelColors.bgInfoOn)
          .onClick(() => { this.editing = null; })
        Button('保存').height(32).fontSize(13).backgroundColor('#007E95')
          .enabled(this.validDraft()).onClick(() => { void this.saveGoal(); })
      }
    }.width('100%').enabled(!this.saving)
  }

  @Builder private QuestDetailSheet(revision: number): void {
    if (this.detailQuest) {
      this.QuestDetailContent(this.quests.find((quest: QuestSnapshot) => quest.questId === this.detailQuest?.questId) ??
        this.detailQuest, revision)
    }
  }

  @Builder private QuestDetailContent(quest: QuestSnapshot, revision: number): void {
    Column({ space: 16 }) {
      Text(`${this.detailReady && quest.state === QUEST_STATE_ACTIVE ? '🆗 ' : ''}${normalizeQuestText(quest.title || '任务详情')}`)
        .fontSize(20)
        .fontWeight(FontWeight.Bold)
        .fontColor(PanelColors.txtPrimary)
        .width('100%')
        .padding({ right: 30 })

      Row({ space: 12 }) {
        Text(`周期：${questResetTypeLabel(quest.type)}`)
          .fontSize(14)
          .fontWeight(FontWeight.Bold)
          .fontColor(PanelColors.txtPrimary)
          .padding({ left: 12, right: 12, top: 6, bottom: 6 })
          .backgroundColor(PanelColors.bgInfoOn)
          .borderRadius(8)
        Text(questProgressLabel(quest.progress, quest.state))
          .fontSize(14)
          .fontColor(quest.state === 3 ? PanelColors.questSatisfied : PanelColors.txtSub)
      }
      .width('100%')

      Scroll() {
        Column({ space: 18 }) {
          if (this.detailProgress) {
            Column({ space: 12 }) {
              Row() {
                Text('任务计数').fontSize(16).fontWeight(FontWeight.Bold).fontColor(PanelColors.txtPrimary)
                Blank()
                Text(this.detailProgress?.label ?? '')
                  .fontSize(28)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(this.detailProgress?.anySatisfied ? PanelColors.questSatisfied : PanelColors.stat)
              }
              .width('100%')

              ForEach(this.detailProgress?.items ?? [], (item: QuestGoalProgress) => {
                Column({ space: 10 }) {
                  Row({ space: 8 }) {
                    Text(item.description)
                      .fontSize(16)
                      .fontWeight(item.satisfied ? FontWeight.Bold : FontWeight.Medium)
                      .fontColor(item.satisfied ? PanelColors.questSatisfied : PanelColors.txtPrimary)
                      .layoutWeight(1)
                    Text(item.label)
                      .fontSize(20)
                      .fontWeight(FontWeight.Bold)
                      .fontColor(item.satisfied ? PanelColors.questSatisfied : PanelColors.stat)
                      .flexShrink(0)
                    if (quest.state === QUEST_STATE_ACTIVE && this.editing?.key !== item.key) {
                      Button('修改').height(32).fontSize(13).backgroundColor(PanelColors.bgInfoOn)
                        .fontColor(PanelColors.questReady).enabled(!this.saving)
                        .onClick(() => {
                          this.saveMessage = '';
                          this.draft = String(item.count);
                          this.editing = item;
                        })
                    }
                  }.width('100%')
                  if (quest.state === QUEST_STATE_ACTIVE && this.editing?.key === item.key) {
                    this.CountEditor(item)
                  }
                }
                .width('100%')
                .padding(12)
                .backgroundColor(PanelColors.bg)
                .borderRadius(8)
              }, (item: QuestGoalProgress) => `${item.editToken}-${item.label}-${quest.state}`)
              if (this.saveMessage) {
                Text(this.saveMessage).fontSize(13).fontColor('#FFAA80').width('100%')
              }
            }
            .width('100%')
            .padding(16)
            .backgroundColor(PanelColors.bgInfoOn)
            .borderRadius(12)

            Text(this.detailProgress?.note ?? '')
              .fontSize(12)
              .fontColor(PanelColors.txtSub)
              .width('100%')
          }

          if (this.detailReady && quest.state === QUEST_STATE_ACTIVE) {
            Text(quest.category === 6 ? '未上锁的闲置装备足够（仅检查已识别的装备需求）' : '第一舰队满足编成要求（仅检查编成）')
              .fontSize(14)
              .fontColor(PanelColors.questSatisfied)
              .width('100%')
          }

          Column({ space: 8 }) {
            Text('任务说明').fontSize(14).fontWeight(FontWeight.Bold).fontColor(PanelColors.txtSub)
            Text(normalizeQuestText(quest.detail || '无任务描述'))
              .fontSize(16)
              .fontColor(PanelColors.txtPrimary)
              .lineHeight(24)
              .width('100%')
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
        }
        .width('100%')
      }
      .layoutWeight(1)
      .width('100%')
      .align(Alignment.TopStart)

      Button('关闭')
        .width('100%')
        .fontColor(PanelColors.txtPrimary)
        .backgroundColor(PanelColors.bgInfoOn)
        .onClick(() => { this.detailVisible = false; })
    }
    .height('100%')
    .width('100%')
    .padding({ left: 20, right: 20, top: 28, bottom: 16 })
  }

  @Builder private QuestRow(quest: QuestSnapshot): void {
    Row() {
      Column() {
        Text(questCategoryStyle(quest.category).label)
          .fontSize(this.titleFontSize())
          .fontWeight(FontWeight.Bold)
          .fontColor('#ffffff')
      }
      .width(this.categoryWidth())
      .height('100%')
      .backgroundColor(questCategoryStyle(quest.category).color)
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)

      Text(questResetTypeLabel(quest.type))
        .fontSize(PanelDimens.fontSm)
        .fontColor(PanelColors.txtSub)
        .width(this.periodWidth())
        .textAlign(TextAlign.Center)

      Row({ space: 3 }) {
        if (this.ready(quest)) {
          Text('🆗').fontSize(this.titleFontSize())
        }
        Text(normalizeQuestText(quest.title || '未命名任务'))
          .fontSize(this.titleFontSize())
          .fontColor(PanelColors.txtPrimary)
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
      }
      .height('100%')
      .alignItems(VerticalAlign.Center)
      .layoutWeight(1)
      .padding({ left: this.compact ? 5 : 8, right: this.compact ? 5 : 8 })

      Text(this.progressLabel(quest))
        .fontSize(this.progressFontSize())
        .fontWeight(FontWeight.Bold)
        .fontColor(this.progressColor(quest))
        .width(this.progressWidth())
        .textAlign(TextAlign.End)
        .padding({ right: this.compact ? 5 : 8 })
    }
    .width('100%')
    .height(this.rowHeight())
    .backgroundColor(PanelColors.bgSection)
    .borderWidth({ bottom: PanelDimens.borderW })
    .borderColor(PanelColors.rowBorder)
    .alignItems(VerticalAlign.Center)
    .onClick(() => { this.showQuestDetail(quest); })
  }

  @Builder private EmptyQuestState(): void {
    Column() {
      Text('当前没有已接取任务')
        .fontSize(this.emptyTitleFontSize())
        .fontColor(PanelColors.txtMuted)
        .margin({ top: this.compact ? 16 : 24 })
      Text('打开任务列表或接取任务以更新')
        .fontSize(PanelDimens.fontSm)
        .fontColor(PanelColors.txtFainter)
        .margin({ top: 6 })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Center)
  }

  build() {
    Column() {
      if (this.visibleQuests().length > 0) {
        ForEach(this.visibleQuests(), (quest: QuestSnapshot) => {
          this.QuestRow(quest)
        }, (quest: QuestSnapshot) => `${questRowKey(quest)}-${this.revision}`)
      } else {
        this.EmptyQuestState()
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .bindSheet($$this.detailVisible, this.QuestDetailSheet(this.revision), {
      height: '85%',
      backgroundColor: PanelColors.bg,
      showClose: true,
      dragBar: true,
    })
  }
}
