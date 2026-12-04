<script setup>
import { computed, ref, watch } from 'vue'
import { Clock3, Code2, LogOut, Trophy } from 'lucide-vue-next'
import { api } from '../api'
import GameDialog from './GameDialog.vue'
import IndicatorStrip from './IndicatorStrip.vue'
import UiButton from './UiButton.vue'

const props = defineProps({
  show: Boolean,
  user: Object,
})
const emit = defineEmits(['update:show', 'logout', 'go'])
const loading = ref(false)
const error = ref('')
const summary = ref({ global: null, questions: [], languages: [] })
let request = 0

const initial = computed(() => Array.from(props.user?.name?.trim() || '访客')[0]?.toUpperCase())

async function load() {
  if (!props.show || !props.user) return
  const current = ++request
  loading.value = true
  error.value = ''
  try {
    const result = await api.recordSummary()
    if (current === request) summary.value = result
  } catch (reason) {
    if (current === request) error.value = reason.message
  } finally {
    if (current === request) loading.value = false
  }
}

function clock(ms) {
  if (!Number.isFinite(ms)) return '--:--'
  const seconds = Math.floor(ms / 1000)
  const pad = (value) => String(value).padStart(2, '0')
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`
}

watch(() => props.show, load)
</script>

<template>
  <GameDialog
    :show="show"
    title="个人战绩"
    :width="760"
    @update:show="emit('update:show', $event)"
  >
    <div class="profile-head">
      <span class="profile-avatar"
        >{{ initial
        }}<img
          v-if="user?.avatar"
          :src="user.avatar"
          alt=""
          referrerpolicy="no-referrer"
          @error="$event.target.hidden = true"
      /></span>
      <div>
        <small>OPERATOR RECORD</small>
        <h3>{{ user?.name }}</h3>
        <p>个人最佳记录与达成时使用的词条组合</p>
      </div>
    </div>

    <div v-if="loading" class="record-state">正在读取个人战绩…</div>
    <div v-else-if="error" class="record-state error-text">{{ error }}</div>
    <div v-else-if="!summary.global" class="record-state">暂无已结算的个人成绩</div>
    <template v-else>
      <article class="record-feature">
        <div class="record-label"><Trophy :size="17" />全局最高分</div>
        <div class="record-main">
          <strong class="num">{{ summary.global.score }}</strong>
          <div>
            <h4>{{ summary.global.question.title }}</h4>
            <p>
              <span><Code2 />{{ summary.global.language.name }}</span>
              <span><Clock3 />{{ clock(summary.global.durationMs) }}</span>
            </p>
          </div>
        </div>
        <IndicatorStrip :ids="summary.global.contracts" />
      </article>

      <div class="record-columns">
        <section v-if="summary.questions.length">
          <h4 class="record-section-title">各题目最高分</h4>
          <article v-for="item in summary.questions" :key="item.id" class="record-row">
            <header>
              <strong>{{ item.title }}</strong>
              <span class="num">{{ item.record.score }}</span>
            </header>
            <p>
              {{ item.record.language.name }} · {{ clock(item.record.durationMs) }}
            </p>
            <IndicatorStrip :ids="item.record.contracts" />
          </article>
        </section>

        <section v-if="summary.languages.length">
          <h4 class="record-section-title">各语言最高分</h4>
          <article v-for="item in summary.languages" :key="item.id" class="record-row">
            <header>
              <strong>{{ item.name }}</strong>
              <span class="num">{{ item.record.score }}</span>
            </header>
            <p>
              {{ item.record.question.title }} · {{ clock(item.record.durationMs) }}
            </p>
            <IndicatorStrip :ids="item.record.contracts" />
          </article>
        </section>
      </div>
    </template>

    <template #actions>
      <UiButton kind="dark" @click="emit('logout')"><LogOut :size="17" />退出登录</UiButton>
      <UiButton kind="primary" @click="emit('go')">前往作战</UiButton>
    </template>
  </GameDialog>
</template>

<style scoped>
.profile-head {
  display: flex;
  align-items: center;
  gap: 16px;
  padding-bottom: 16px;
  margin-bottom: 16px;
  border-bottom: 1px solid #ffffff14;
}
.profile-avatar {
  position: relative;
  display: grid;
  place-items: center;
  width: 62px;
  aspect-ratio: 1;
  border-radius: 50%;
  background: linear-gradient(145deg, #494a4f, #27282b);
  box-shadow: 0 0 0 2px #ff640c;
  font-size: 25px;
}
.profile-avatar img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
}
.profile-head small {
  font: 11px var(--font-num);
  letter-spacing: 0.2em;
  color: var(--orange);
}
.profile-head h3 {
  margin: 2px 0;
  font-size: 25px;
  font-weight: 500;
}
.profile-head p {
  font-size: 13px;
  color: var(--muted);
}
.record-state {
  display: grid;
  place-items: center;
  min-height: 180px;
  color: var(--muted);
}
.record-feature {
  padding: 18px;
  border-left: 4px solid var(--gold);
  background: linear-gradient(110deg, #303135, #242529);
}
.record-label {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 12px;
  font-size: 12px;
  letter-spacing: 0.12em;
  color: var(--gold);
}
.record-main {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 14px;
}
.record-main > strong {
  min-width: 78px;
  font-size: 54px;
  font-weight: 400;
  line-height: 1;
}
.record-main h4 {
  margin: 0 0 5px;
  font-size: 20px;
  font-weight: 500;
}
.record-main p,
.record-row p {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: var(--muted);
}
.record-main p span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.record-main svg {
  width: 14px;
  height: 14px;
}
.record-columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  max-height: 46vh;
  margin-top: 18px;
  overflow-y: auto;
  padding-right: 4px;
}
.record-columns section {
  min-width: 0;
}
.record-section-title {
  position: sticky;
  top: 0;
  z-index: 1;
  margin: 0 0 8px;
  padding: 6px 0;
  background: #242529;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.08em;
  color: var(--soft);
}
.record-row {
  margin-bottom: 8px;
  padding: 12px 14px;
  border-left: 2px solid #ffffff1c;
  background: #1d1e22;
}
.record-row header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.record-row header strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 500;
}
.record-row header span {
  font-size: 25px;
  color: var(--orange);
}
.record-row p {
  margin: 1px 0 8px;
}

@media (max-width: 700px) {
  .record-columns {
    grid-template-columns: 1fr;
  }
}
</style>
