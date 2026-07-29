import * as state from '../state.js';
import * as challengesApi from '../api/challenges.js';
import { openSheet } from '../components/sheet.js';
import { toast, errorToast } from '../components/toast.js';
import { escapeHtml, toLocalInputValue, fromLocalInputValue } from '../lib/format.js';
import { METRICS, METRIC_ORDER } from '../lib/metrics.js';
import { TEMPLATES, TEMPLATE_CATEGORIES, UNIT_SUGGESTIONS, CATEGORY_SUGGESTIONS } from '../data/templates.js';
import { once } from '../lib/dom.js';
import { describeError } from '../supabase.js';

export function render(container, { id } = {}) {
  const editing = id ? state.challengeById(id) : null;

  const form = {
    title: editing?.title ?? '',
    description: editing?.description ?? '',
    category: editing?.category ?? '',
    metric: editing?.metric ?? 'cumulative',
    target: editing?.target_value ?? '',
    unit: editing?.unit ?? '',
    deadline: editing?.deadline ?? '',
    checklistItems: editing ? state.checklistItemsFor(editing.id).map((item) => item.label) : [],
  };

  // Zeit-Ziele werden in Sekunden gespeichert, aber in Minuten eingegeben.
  if (form.metric === 'duration' && form.target) form.target = Number(form.target) / 60;

  container.innerHTML = `
    <section class="view view--form">
      <header class="detail__head">
        <a class="btn btn--icon" href="${editing ? `#/c/${editing.id}` : '#/'}" aria-label="Zurück">←</a>
        <h1 class="detail__title">${editing ? 'Challenge bearbeiten' : 'Neue Challenge'}</h1>
        ${editing ? '' : '<button class="btn btn--ghost btn--sm" type="button" data-templates>Vorlagen</button>'}
      </header>

      <form class="form" data-form novalidate>
        <label class="field">
          <span class="field__label">Titel</span>
          <input class="input" type="text" name="title" required maxlength="120"
                 placeholder="z. B. 200 Dreier treffen" value="${escapeHtml(form.title)}" />
        </label>

        <label class="field">
          <span class="field__label">Beschreibung <small>optional</small></span>
          <textarea class="input" name="description" rows="2"
                    placeholder="Regeln, Ort, Ausreden …">${escapeHtml(form.description)}</textarea>
        </label>

        <label class="field">
          <span class="field__label">Kategorie <small>optional</small></span>
          <input class="input" type="text" name="category" list="category-list"
                 placeholder="Basketball" value="${escapeHtml(form.category)}" />
          <datalist id="category-list">
            ${CATEGORY_SUGGESTIONS.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}
          </datalist>
        </label>

        <fieldset class="field">
          <legend class="field__label">Wie wird gemessen?</legend>
          <div class="metric-tiles" data-metric-tiles>
            ${METRIC_ORDER.map((key) => {
              const metric = METRICS[key];
              return `
              <button type="button" class="metric-tile${key === form.metric ? ' is-selected' : ''}"
                      data-metric="${key}" aria-pressed="${key === form.metric}">
                <span class="metric-tile__icon">${metric.icon}</span>
                <span class="metric-tile__title">${escapeHtml(metric.title)}</span>
                <span class="metric-tile__example">${escapeHtml(metric.example)}</span>
              </button>`;
            }).join('')}
          </div>
          <p class="hint" data-metric-hint>${escapeHtml(METRICS[form.metric].hint)}</p>
        </fieldset>

        <div data-target-block></div>

        <label class="field">
          <span class="field__label">Deadline <small>optional</small></span>
          <input class="input" type="datetime-local" name="deadline"
                 value="${escapeHtml(toLocalInputValue(form.deadline))}" />
        </label>

        <datalist id="unit-list">
          ${UNIT_SUGGESTIONS.map((u) => `<option value="${escapeHtml(u)}"></option>`).join('')}
        </datalist>

        <button class="btn btn--accent btn--block btn--lg" type="submit" data-submit>
          ${editing ? 'Änderungen speichern' : 'Challenge anlegen'}
        </button>
      </form>
    </section>
  `;

  const formEl = container.querySelector('[data-form]');
  const targetBlock = container.querySelector('[data-target-block]');

  function renderTargetBlock() {
    if (form.metric === 'binary') {
      targetBlock.innerHTML = '<p class="hint">Kein Zielwert nötig – hier zählt nur geschafft oder nicht.</p>';
      return;
    }
    if (form.metric === 'checklist') {
      targetBlock.innerHTML = `
        <label class="field">
          <span class="field__label">Punkte der Checkliste <small>eine Zeile pro Punkt</small></span>
          <textarea class="input" name="checklist" rows="6"
                    placeholder="Sonnenaufgang&#10;Sprungfoto&#10;Etwas Rotes">${escapeHtml(form.checklistItems.join('\n'))}</textarea>
        </label>`;
      return;
    }
    const isDuration = form.metric === 'duration';
    const isPerPerson = form.metric === 'per_person';
    targetBlock.innerHTML = `
      <div class="field-row">
        <label class="field">
          <span class="field__label">${isDuration ? 'Ziel in Minuten' : isPerPerson ? 'Ziel pro Person' : 'Teamziel'}</span>
          <input class="input input--number" type="number" name="target" step="any" min="0" inputmode="decimal"
                 placeholder="200" value="${escapeHtml(String(form.target ?? ''))}" />
        </label>
        ${
          isDuration
            ? ''
            : `<label class="field">
                 <span class="field__label">Einheit</span>
                 <input class="input" type="text" name="unit" list="unit-list" placeholder="Treffer"
                        value="${escapeHtml(form.unit)}" />
               </label>`
        }
      </div>
      ${isPerPerson ? '<p class="hint">Geschafft ist die Challenge erst, wenn <strong>alle</strong> ihr Ziel erreicht haben.</p>' : ''}
    `;
  }

  function applyValues() {
    formEl.elements.title.value = form.title;
    formEl.elements.description.value = form.description;
    formEl.elements.category.value = form.category;
    if (formEl.elements.target) formEl.elements.target.value = form.target ?? '';
    if (formEl.elements.unit) formEl.elements.unit.value = form.unit ?? '';
    if (formEl.elements.checklist) formEl.elements.checklist.value = form.checklistItems.join('\n');
  }

  function readForm() {
    form.title = formEl.elements.title.value.trim();
    form.description = formEl.elements.description.value.trim();
    form.category = formEl.elements.category.value.trim();
    form.deadline = fromLocalInputValue(formEl.elements.deadline.value);
    form.target = formEl.elements.target ? formEl.elements.target.value : '';
    form.unit = formEl.elements.unit ? formEl.elements.unit.value.trim() : '';
    form.checklistItems = formEl.elements.checklist
      ? formEl.elements.checklist.value.split('\n').map((line) => line.trim()).filter(Boolean)
      : form.checklistItems;
  }

  renderTargetBlock();

  container.querySelector('[data-metric-tiles]').addEventListener('click', (event) => {
    const tile = event.target.closest('[data-metric]');
    if (!tile) return;
    readForm();
    form.metric = tile.dataset.metric;
    container.querySelectorAll('[data-metric]').forEach((el) => {
      const selected = el === tile;
      el.classList.toggle('is-selected', selected);
      el.setAttribute('aria-pressed', String(selected));
    });
    container.querySelector('[data-metric-hint]').textContent = METRICS[form.metric].hint;
    if (!form.unit && METRICS[form.metric].defaultUnit) form.unit = METRICS[form.metric].defaultUnit;
    renderTargetBlock();
    applyValues();
  });

  container.querySelector('[data-templates]')?.addEventListener('click', () => {
    openTemplatePicker((template) => {
      form.title = template.title;
      form.category = template.category;
      form.metric = template.metric;
      form.unit = template.unit ?? '';
      form.target =
        template.metric === 'duration' && template.target ? Number(template.target) / 60 : template.target ?? '';
      form.checklistItems = template.checklistItems ?? [];
      container.querySelectorAll('[data-metric]').forEach((el) => {
        const selected = el.dataset.metric === form.metric;
        el.classList.toggle('is-selected', selected);
        el.setAttribute('aria-pressed', String(selected));
      });
      container.querySelector('[data-metric-hint]').textContent = METRICS[form.metric].hint;
      renderTargetBlock();
      applyValues();
      toast('Vorlage übernommen – Werte kannst du noch anpassen.');
    });
  });

  const submit = once(async (event) => {
    event.preventDefault();
    readForm();

    if (!form.title) {
      errorToast('Bitte einen Titel eingeben.');
      formEl.elements.title.focus();
      return;
    }
    const needsTarget = !['binary', 'checklist'].includes(form.metric);
    const targetNumber = Number(form.target);
    if (needsTarget && (!targetNumber || targetNumber <= 0)) {
      errorToast('Bitte einen Zielwert größer als 0 angeben.');
      return;
    }
    if (form.metric === 'checklist' && form.checklistItems.length === 0) {
      errorToast('Eine Checkliste braucht mindestens einen Punkt.');
      return;
    }

    const targetValue = needsTarget ? (form.metric === 'duration' ? targetNumber * 60 : targetNumber) : null;

    try {
      if (editing) {
        const updated = await challengesApi.updateChallenge(editing.id, {
          title: form.title,
          description: form.description || null,
          category: form.category || null,
          metric: form.metric,
          target_value: targetValue,
          unit: form.metric === 'duration' ? 'Sekunden' : form.unit || null,
          deadline: form.deadline,
        });
        state.upsertChallenge(updated);
        if (form.metric === 'checklist') {
          const items = await challengesApi.replaceChecklistItems(editing.id, form.checklistItems);
          state.setChecklistItems(editing.id, items);
        }
        toast('Gespeichert.', { variant: 'success' });
        location.hash = `#/c/${editing.id}`;
      } else {
        const { challenge, checklistItems } = await challengesApi.createChallenge(state.getState().eventId, {
          title: form.title,
          description: form.description,
          category: form.category,
          metric: form.metric,
          targetValue,
          unit: form.metric === 'duration' ? 'Sekunden' : form.unit,
          deadline: form.deadline,
          sortOrder: state.getState().challenges.length,
          checklistItems: form.checklistItems,
        });
        state.upsertChallenge(challenge);
        if (checklistItems.length) state.setChecklistItems(challenge.id, checklistItems);
        toast('Challenge angelegt.', { variant: 'success' });
        location.hash = `#/c/${challenge.id}`;
      }
    } catch (error) {
      errorToast(describeError(error));
    }
  });

  formEl.addEventListener('submit', submit);

  return () => {};
}

function openTemplatePicker(onPick) {
  openSheet({
    title: 'Vorlagen',
    subtitle: `${TEMPLATES.length} fertige Challenges`,
    body: `
      <div class="chips chips--scroll" data-template-filter>
        <button type="button" class="chip is-selected" data-cat="all">Alle</button>
        ${TEMPLATE_CATEGORIES.map(
          (cat) => `<button type="button" class="chip" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
        ).join('')}
      </div>
      <ul class="template-list" data-template-list></ul>
    `,
    onMount(sheet, close) {
      const list = sheet.querySelector('[data-template-list]');
      let category = 'all';

      function renderList() {
        const items = TEMPLATES.filter((t) => category === 'all' || t.category === category);
        list.innerHTML = items
          .map((template) => {
            const index = TEMPLATES.indexOf(template);
            const metric = METRICS[template.metric];
            return `
            <li>
              <button type="button" class="template" data-template="${index}">
                <span class="template__icon">${metric.icon}</span>
                <span class="template__body">
                  <strong>${escapeHtml(template.title)}</strong>
                  <small>${escapeHtml(template.category)} · ${escapeHtml(metric.title)}</small>
                </span>
              </button>
            </li>`;
          })
          .join('');
      }

      renderList();

      sheet.querySelector('[data-template-filter]').addEventListener('click', (event) => {
        const chip = event.target.closest('[data-cat]');
        if (!chip) return;
        category = chip.dataset.cat;
        sheet.querySelectorAll('[data-cat]').forEach((el) => el.classList.toggle('is-selected', el === chip));
        renderList();
      });

      list.addEventListener('click', (event) => {
        const button = event.target.closest('[data-template]');
        if (!button) return;
        onPick(TEMPLATES[Number(button.dataset.template)]);
        close();
      });
    },
  });
}
