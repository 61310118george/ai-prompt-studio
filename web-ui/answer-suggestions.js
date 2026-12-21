// Suggestion choices are local edits. They never call AI or modify other fields.
export function createAnswerHistory() {
  return {lastApplied: null, history: []};
}

export function canReplaceDirectly(state, current) {
  return !current.trim() || current === state.lastApplied;
}

export function applyAnswer(state, current, suggestion, mode, maxLength) {
  const next = mode === 'append' && current.trim()
    ? `${current}\n${suggestion}` : suggestion;
  if (next.length > maxLength) throw Error('加入後超過欄位長度限制，請先縮短內容。');
  if (next === current) return current;
  state.history.push({before: current, after: next});
  state.lastApplied = mode === 'append' && current.trim() ? null : next;
  return next;
}

export function undoAnswer(state) {
  const edit = state.history.pop();
  if (!edit) return null;
  state.lastApplied = null;
  return edit.before;
}

export function mountAnswerSuggestions(input, suggestions, state) {
  if (!Array.isArray(suggestions) || !suggestions.length) return;
  const area = document.createElement('div');
  area.className = 'answer-suggestions';
  area.setAttribute('role', 'group');
  area.setAttribute('aria-label', 'AI 建議答案，點選後可修改');
  const choices = document.createElement('div');
  choices.className = 'answer-suggestion-choices';
  const caption = document.createElement('span');
  caption.textContent = '建議答案';
  choices.append(caption);
  const conflict = document.createElement('div');
  conflict.className = 'answer-suggestion-conflict';
  conflict.hidden = true;
  const message = document.createElement('p');
  message.className = 'field-help';
  message.setAttribute('role', 'status');
  let pending = null;
  let applying = false;

  function button(label, handler, parent = choices) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'button secondary compact-button';
    element.textContent = label;
    element.onclick = handler;
    parent.append(element);
    return element;
  }

  function dismiss() {
    pending = null;
    conflict.hidden = true;
  }

  function updateInput(value) {
    applying = true;
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    applying = false;
    undo.disabled = !state.history.length;
    dismiss();
    input.focus({preventScroll: true});
  }

  function apply(text, mode) {
    try {
      const next = applyAnswer(state, input.value, text, mode, input.maxLength > 0 ? input.maxLength : 20000);
      updateInput(next);
      message.textContent = '已填入，可繼續修改或復原。';
    } catch (error) {
      message.textContent = error.message;
    }
  }

  for (const suggestion of suggestions.slice(0, 3)) {
    const choice = button(suggestion.label, () => {
      if (canReplaceDirectly(state, input.value)) {
        apply(suggestion.text, 'replace');
      } else {
        pending = suggestion.text;
        preview.textContent = `原有內容尚未變更。建議：${suggestion.text}`;
        conflict.hidden = false;
        message.textContent = '請選擇替換、加到後面，或取消。';
      }
    });
    choice.dataset.answerSuggestion = '';
    choice.title = suggestion.text;
  }
  const undo = button('復原', () => {
    const edit = state.history.at(-1);
    if (!edit) return;
    if (input.value !== edit.after && !window.confirm('內容已手動修改，復原會還原至套用建議前的內容。確定復原？')) return;
    updateInput(undoAnswer(state));
    message.textContent = '已還原套用建議前的內容。';
  });
  undo.dataset.answerUndo = '';
  undo.disabled = !state.history.length;
  const preview = document.createElement('p');
  conflict.append(preview);
  button('替換', () => {if (pending !== null) apply(pending, 'replace');}, conflict).dataset.answerReplace = '';
  button('加到後面', () => {if (pending !== null) apply(pending, 'append');}, conflict).dataset.answerAppend = '';
  button('取消', () => {dismiss(); message.textContent = '已保留原有內容。';}, conflict);
  input.addEventListener('input', () => {
    if (applying) return;
    state.lastApplied = null;
    dismiss();
    message.textContent = '';
  });
  area.append(choices, conflict, message);
  input.before(area);
}
