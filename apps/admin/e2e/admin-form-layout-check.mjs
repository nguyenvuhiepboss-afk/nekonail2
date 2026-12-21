import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Dùng kết quả của admin-form-visual-baseline.mjs làm đầu vào.
const report = process.argv[2] ?? '/tmp/neko-admin-form-baseline/ket-qua.json';
const { viewports } = JSON.parse(await readFile(report, 'utf8'));
assert.deepEqual(viewports.map(({ width }) => width), [320, 390, 1440]);

const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
}

for (const { width, focus, validation, styles, snapshots } of viewports) {
  check(styles.card.border.startsWith('2px solid'), `${width}px: viền khung chưa đủ 2 px`);
  check(styles.idleTime.border.startsWith('2px solid'), `${width}px: viền ô chưa đủ 2 px`);
  check(styles.focusedTime.outline.startsWith('3px solid'), `${width}px: thiếu đường bao tiêu điểm`);
  check(styles.gapBelowStore >= 28, `${width}px: hai nhóm Cài đặt quá sát nhau`);
  for (const [form, steps] of Object.entries(focus)) {
    check(steps.every(({ matched }) => matched), `${width}px: sai thứ tự Tab trong ${form}`);
  }
  for (const [name, state] of Object.entries(validation)) {
    const linked = state.descriptionReference?.split(/\s+/).some((id) => id.endsWith('-error'));
    const nearControl = state.gap !== null && state.gap >= 0 && state.gap <= 8;
    check(state.invalid === 'true' && linked && nearControl && state.alerts.length === 1,
      `${width}px: lỗi ${name} chưa được liên kết sát ô (${state.gap} px)`);
    if (name !== 'billPhoto') {
      check(state.active, `${width}px: ô ${name} thiếu tiêu điểm sau khi gửi`);
    }
  }
  for (const { file, layout } of snapshots) {
    const { dialog } = layout;
    check(layout.page <= layout.viewport && (!dialog || dialog.content <= dialog.viewport),
      `${file}: nội dung tràn ngang`);
  }
}

assert.deepEqual(failures, []);
console.log('Đạt kiểm tra viền, khoảng cách, lỗi cạnh ô, thứ tự Tab và bề rộng ở 320, 390 và 1440 px.');
