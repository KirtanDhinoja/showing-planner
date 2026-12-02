'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CITIES, SLOTS, TIMEZONE, type CityId } from '../lib/config';
import type { Recommendation, ScoredSlot } from '../lib/recommend';
import type { ShowingView, WeatherState } from '../lib/showings';

interface ForecastResponse extends Recommendation {
  city: CityId;
  cityName: string;
  fetchedAt: string;
  stale: boolean;
}

interface ShowingsResponse {
  showings: ShowingView[];
  weatherIssue: boolean;
}

interface ApiErrorShape {
  code: string;
  message: string;
  details?: { field: string; message: string }[];
}

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details: { field: string; message: string }[] = [],
  ) {
    super(message);
    this.name = 'RequestError';
  }
}

async function requestData<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: 'no-store' });
  } catch {
    throw new RequestError('Could not reach the planner. Check your connection and try again.', 0, 'NETWORK_ERROR');
  }

  let body: { data?: T; error?: ApiErrorShape };
  try {
    body = await response.json();
  } catch {
    throw new RequestError('The planner returned an unreadable response.', response.status, 'INVALID_RESPONSE');
  }

  if (!response.ok || !body.data) {
    const error = body.error;
    throw new RequestError(
      error?.message ?? 'The request could not be completed.',
      response.status,
      error?.code ?? 'REQUEST_FAILED',
      error?.details ?? [],
    );
  }
  return body.data;
}

function torontoDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function torontoHour(): number {
  return Number(new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(new Date()));
}

function addCalendarDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function formatDateLabel(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatTimestamp(value: string | null): string {
  if (!value) return 'Time unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function scoreTone(label: string | null | undefined): string {
  return label?.toLowerCase() ?? 'unavailable';
}

function WeatherBadge({ state, fetchedAt, location = 'Toronto' }: { state: WeatherState; fetchedAt: string | null; location?: string }) {
  const label = state === 'fresh' ? 'Live forecast' : state === 'stale' ? 'Saved forecast' : 'Weather unavailable';
  return (
    <span className={`weather-badge weather-${state}`} title={fetchedAt ? `Forecast updated ${formatTimestamp(fetchedAt)} ${location} local time` : undefined}>
      <span className="status-dot" aria-hidden="true" />
      {label}
    </span>
  );
}

function ScorePill({ score, label }: { score: number | null; label: string | null }) {
  if (score === null || label === null) return <span className="score-pill unavailable">Not rated</span>;
  return <span className={`score-pill ${scoreTone(label)}`}>{label} · {score}</span>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
    </div>
  );
}

interface SelectOption {
  value: string;
  label: string;
}

function AnimatedSelect({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  label: string;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  const openMenu = () => {
    if (options.length === 0) return;
    setActiveIndex(selectedIndex);
    setOpen(true);
    requestAnimationFrame(() => listRef.current?.focus());
  };

  const choose = (option: SelectOption) => {
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    } else if ((event.key === 'Enter' || event.key === ' ') && options[activeIndex]) {
      event.preventDefault();
      choose(options[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className={`animated-select ${open ? 'is-open' : ''}`} ref={rootRef}>
      <button
        className="select-trigger"
        type="button"
        ref={triggerRef}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        disabled={options.length === 0}
        onClick={() => open ? setOpen(false) : openMenu()}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            openMenu();
          }
        }}
      >
        <span>{selected?.label ?? 'No times available'}</span>
        <span className="select-chevron" aria-hidden="true">⌄</span>
      </button>
      {open && (
        <div
          className="select-menu"
          id={`${id}-listbox`}
          role="listbox"
          aria-label={label}
          aria-activedescendant={`${id}-option-${activeIndex}`}
          tabIndex={0}
          ref={listRef}
          onKeyDown={handleListKeyDown}
        >
          {options.map((option, index) => (
            <div
              id={`${id}-option-${index}`}
              className={`select-option ${index === activeIndex ? 'is-active' : ''} ${option.value === value ? 'is-selected' : ''}`}
              role="option"
              aria-selected={option.value === value}
              key={option.value}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(option)}
            >
              <span>{option.label}</span>
              {option.value === value && <span className="option-check" aria-hidden="true">✓</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function slotSummary(slot: ScoredSlot): string {
  return slot.reason || 'Forecast details are unavailable for this time.';
}

export default function Planner() {
  const bookingPanelRef = useRef<HTMLElement>(null);
  const attentionTimer = useRef<number | null>(null);
  const [city, setCity] = useState<CityId>('toronto');
  const [forecast, setForecast] = useState<ForecastResponse | null>(null);
  const [forecastLoading, setForecastLoading] = useState(true);
  const [forecastError, setForecastError] = useState('');
  const [forecastReload, setForecastReload] = useState(0);
  const [showings, setShowings] = useState<ShowingView[]>([]);
  const [showingsLoading, setShowingsLoading] = useState(true);
  const [showingsError, setShowingsError] = useState('');
  const [showingsReload, setShowingsReload] = useState(0);
  const [selectedDate, setSelectedDate] = useState(() => torontoDate());
  const [slotStart, setSlotStart] = useState<number>(12);
  const [address, setAddress] = useState('');
  const [agentName, setAgentName] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<RequestError | null>(null);
  const [savedMessage, setSavedMessage] = useState('');
  const [selectionMessage, setSelectionMessage] = useState('');
  const [bookingAttention, setBookingAttention] = useState(false);

  useEffect(() => {
    let active = true;
    requestData<ForecastResponse>(`/api/forecast?city=${encodeURIComponent(city)}`)
      .then((data) => {
        if (active) setForecast(data);
      })
      .catch((error: unknown) => {
        if (active) {
          setForecast(null);
          setForecastError(error instanceof Error ? error.message : 'Could not load the forecast.');
        }
      })
      .finally(() => {
        if (active) setForecastLoading(false);
      });
    return () => { active = false; };
  }, [city, forecastReload]);

  useEffect(() => {
    let active = true;
    requestData<ShowingsResponse>('/api/showings')
      .then((data) => {
        if (active) setShowings(data.showings);
      })
      .catch((error: unknown) => {
        if (active) setShowingsError(error instanceof Error ? error.message : 'Could not load saved showings.');
      })
      .finally(() => {
        if (active) setShowingsLoading(false);
      });
    return () => { active = false; };
  }, [showingsReload]);

  const currentForecast = forecast?.city === city ? forecast : null;
  const firstBookableDay = currentForecast?.days.find((day) => day.slots.length > 0);
  const activeDate = currentForecast?.days.some((day) => day.date === selectedDate && day.slots.length > 0)
    ? selectedDate
    : firstBookableDay?.date ?? selectedDate;
  const selectedDay = currentForecast?.days.find((day) => day.date === activeDate) ?? null;
  const formSlots = selectedDay?.slots ?? SLOTS
    .filter((slot) => activeDate > torontoDate() || slot.start > torontoHour())
    .map((slot) => ({
      date: activeDate,
      slotStart: slot.start,
      slotLabel: slot.label,
      score: null,
      label: null,
      reason: 'Forecast unavailable for this time',
    }));
  const dateOptions = currentForecast
    ? currentForecast.days.map((day) => ({
      value: day.date,
      label: `${day.isToday ? 'Today · ' : ''}${day.dayLabel}`,
    }))
    : Array.from({ length: 7 }, (_, index) => {
      const date = addCalendarDays(torontoDate(), index);
      return { value: date, label: `${index === 0 ? 'Today · ' : ''}${formatDateLabel(date)}` };
    });
  const activeSlotStart = formSlots.some((slot) => slot.slotStart === slotStart)
    ? slotStart
    : formSlots[0]?.slotStart ?? slotStart;

  const submitShowing = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setSavedMessage('');
    try {
      const result = await requestData<ShowingView>('/api/showings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ city, address, agentName, date: activeDate, slotStart: activeSlotStart }),
      });
      setSavedMessage(
        result.weatherState === 'unavailable'
          ? 'Showing saved. Weather is unavailable, so no booking-time score was recorded.'
          : result.weatherState === 'stale'
            ? 'Showing saved using the most recently cached forecast.'
            : 'Showing saved. It is now in your upcoming list.',
      );
      setAddress('');
      setShowingsLoading(true);
      setShowingsError('');
      setShowingsReload((value) => value + 1);
    } catch (error) {
      setFormError(error instanceof RequestError
        ? error
        : new RequestError('Could not save the showing. Please try again.', 0, 'REQUEST_FAILED'));
    } finally {
      setSaving(false);
    }
  };

  const refreshAll = () => {
    setForecastLoading(true);
    setForecastError('');
    setShowingsLoading(true);
    setShowingsError('');
    setForecastReload((value) => value + 1);
    setShowingsReload((value) => value + 1);
  };

  const refreshForecast = () => {
    setForecastLoading(true);
    setForecastError('');
    setForecastReload((value) => value + 1);
  };

  const refreshSavedShowings = () => {
    setShowingsLoading(true);
    setShowingsError('');
    setShowingsReload((value) => value + 1);
  };

  const planSlot = (date: string, start: number) => {
    const slot = SLOTS.find((item) => item.start === start);
    const day = currentForecast?.days.find((item) => item.date === date);
    setSelectedDate(date);
    setSlotStart(start);
    setSelectionMessage(`Selected ${day?.dayLabel ?? formatDateLabel(date)} · ${slot?.label ?? `${start}:00`}. Complete the details below.`);
    setBookingAttention(true);
    if (attentionTimer.current !== null) window.clearTimeout(attentionTimer.current);
    attentionTimer.current = window.setTimeout(() => setBookingAttention(false), 1700);
    bookingPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    bookingPanelRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => () => {
    if (attentionTimer.current !== null) window.clearTimeout(attentionTimer.current);
  }, []);

  const rankedSlots = currentForecast?.rankedSlots ?? [];
  const topSlots = rankedSlots.slice(0, 3);
  const rankedDates = new Set(currentForecast?.rankedDays.slice(0, 3).map((day) => day.date) ?? []);

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Showing Day Planner home">
          <span className="brand-mark" aria-hidden="true"><span /></span>
          <span className="brand-copy"><strong>Showing Day</strong><span>PLANNER</span></span>
        </a>
        <div className="topbar-right">
          <span className="timezone-tag" title="GTA showing times use Eastern Time"><span aria-hidden="true">◷</span> {CITIES[city].name} local time</span>
          <button className="icon-button refresh-button" type="button" onClick={refreshAll} aria-label="Refresh forecasts and showings" title="Refresh">
            <span aria-hidden="true">↻</span><span className="refresh-label">Refresh</span>
          </button>
        </div>
      </header>

      <section className="welcome" id="top">
        <div className="welcome-copy">
          <p className="eyebrow">GREATER TORONTO AREA · SHOWING OUTLOOK</p>
          <h1>Find the right day<br className="desktop-break" /> to open the door.</h1>
          <p className="welcome-subtitle">A clear, weather-aware plan for your next property showing.</p>
        </div>
        <div className="city-picker">
          <span className="city-picker-label">Planning in</span>
          <AnimatedSelect
            label="Choose a city"
            value={city}
            options={Object.entries(CITIES).map(([id, value]) => ({ value: id, label: value.name }))}
            onChange={(value) => {
              setForecastLoading(true);
              setForecastError('');
              setCity(value as CityId);
            }}
          />
        </div>
      </section>

      {currentForecast?.stale && (
        <div className="notice notice-warning" role="status">
          <span className="notice-icon" aria-hidden="true">!</span>
          <span><strong>Showing a saved forecast.</strong> Open-Meteo is temporarily unavailable. Updated {formatTimestamp(currentForecast.fetchedAt)} {CITIES[city].name} local time.</span>
        </div>
      )}
      {forecastError && (
        <div className="notice notice-error" role="alert">
          <span className="notice-icon" aria-hidden="true">!</span>
          <span><strong>Forecast unavailable.</strong> {forecastError}</span>
          <button type="button" className="text-button" onClick={refreshForecast}>Try again</button>
        </div>
      )}

      <div className="main-grid">
        <section className="panel forecast-panel" aria-labelledby="week-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">THE WEEK AHEAD</p>
              <h2 id="week-title">Showing weather</h2>
            </div>
            {currentForecast && (
              <div className="forecast-freshness">
                <WeatherBadge state={currentForecast.stale ? 'stale' : 'fresh'} fetchedAt={currentForecast.fetchedAt} location={CITIES[city].name} />
                <span>Updated {formatTimestamp(currentForecast.fetchedAt)} {CITIES[city].name} local time</span>
              </div>
            )}
          </div>

          {forecastLoading ? (
            <div className="loading-block" aria-live="polite"><span className="spinner" />Loading the {CITIES[city].name} forecast…</div>
          ) : currentForecast ? (
            <>
              <div className="day-strip">
                {currentForecast.days.map((day) => (
                  <button
                    type="button"
                    className={`day-chip ${activeDate === day.date ? 'selected' : ''} ${rankedDates.has(day.date) ? 'recommended-day' : ''}`}
                    key={day.date}
                    onClick={() => setSelectedDate(day.date)}
                    aria-label={`${day.isToday ? 'Today' : day.dayLabel}, ${day.summary.tempHigh === null ? 'temperature unavailable' : `high ${Math.round(day.summary.tempHigh)} degrees`}`}
                    aria-pressed={activeDate === day.date}
                  >
                    <span>{day.isToday ? 'Today' : day.dayLabel.split(',')[0]}</span>
                    <strong>{day.dayLabel.split(', ')[1]}</strong>
                    {day.best && <small>{day.best.score} pts</small>}
                  </button>
                ))}
              </div>

              {selectedDay ? (
                <div className="selected-day-content">
                  <div className="day-summary">
                    <div>
                      <p className="eyebrow">{selectedDay.dayLabel}{selectedDay.isToday ? ' · TODAY' : ''}</p>
                      <h3>{CITIES[city].name}, Ontario</h3>
                    </div>
                    <div className="summary-metrics">
                      <Metric label="High / low" value={selectedDay.summary.tempHigh === null
                        ? '—'
                        : `${Math.round(selectedDay.summary.tempHigh)}° / ${selectedDay.summary.tempLow === null ? '—' : Math.round(selectedDay.summary.tempLow)}°`}
                      />
                      <Metric label="Rain chance" value={selectedDay.summary.maxRainChance === null ? '—' : `${Math.round(selectedDay.summary.maxRainChance)}%`} />
                      <Metric label="Precipitation" value={selectedDay.summary.precipMm === null ? '—' : `${selectedDay.summary.precipMm.toFixed(1)} mm`} />
                      <Metric label="Snow" value={selectedDay.summary.snowCm === null ? '—' : `${selectedDay.summary.snowCm.toFixed(1)} cm`} />
                    </div>
                  </div>

                  <div className="slots-heading">
                    <div><h3>Choose a time window</h3><p>Two-hour slots · {CITIES[city].name} local time</p></div>
                    <span className="slot-count">{selectedDay.slots.length} available</span>
                  </div>
                  {selectedDay.slots.length === 0 ? (
                    <div className="inline-empty">No bookable slots remain today. Choose another day to plan a showing.</div>
                  ) : (
                    <div className="slot-grid">
                      {selectedDay.slots.map((slot) => (
                        <button
                          className={`slot-card ${activeSlotStart === slot.slotStart && activeDate === slot.date ? 'slot-selected' : ''}`}
                          type="button"
                          key={`${slot.date}-${slot.slotStart}`}
                          onClick={() => planSlot(slot.date, slot.slotStart)}
                          aria-pressed={activeSlotStart === slot.slotStart && activeDate === slot.date}
                        >
                          <span className="slot-time">{slot.slotLabel}</span>
                          <ScorePill score={slot.score} label={slot.label} />
                          <span className="slot-reason">{slot.reason}</span>
                          <span className="slot-action">Use this time <span aria-hidden="true">→</span></span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="inline-empty">Forecast details are not available for this day.</div>
              )}
              <p className="forecast-footnote">Forecast for the city center; property conditions may vary.</p>
            </>
          ) : (
            <div className="empty-state compact-empty">
              <span className="empty-icon" aria-hidden="true">☁</span>
              <h3>We couldn’t load this forecast</h3>
              <p>You can still save a showing. We’ll show its weather status when available.</p>
            </div>
          )}
        </section>

        <aside className={`panel booking-panel ${bookingAttention ? 'booking-attention' : ''}`} aria-labelledby="booking-title" ref={bookingPanelRef} tabIndex={-1}>
          <div className="booking-topline"><span className="eyebrow">PLAN A VISIT</span><span className="booking-step">01 / SAVE</span></div>
          <h2 id="booking-title">Save a showing</h2>
          <p className="booking-intro">Add the details so your team can keep the day in view.</p>

          {savedMessage && <div className="form-success" role="status">{savedMessage}</div>}
          {selectionMessage && <div className="selection-notice" role="status">{selectionMessage}</div>}
          {formError && (
            <div className="form-error" role="alert">
              <strong>{formError.code === 'DUPLICATE_SHOWING' ? 'This time is already booked.' : formError.message}</strong>
              {formError.details.length > 0 && <ul>{formError.details.map((detail, index) => <li key={`${detail.field}-${index}`}>{detail.message}</li>)}</ul>}
            </div>
          )}

          <form className="booking-form" onSubmit={submitShowing}>
            <label className="field-label" htmlFor="property-address">Property address</label>
            <input id="property-address" name="address" autoComplete="street-address" placeholder="e.g. 12 Queen St W" minLength={3} maxLength={200} required value={address} onChange={(event) => setAddress(event.target.value)} />

            <label className="field-label" htmlFor="agent-name">Agent name</label>
            <input id="agent-name" name="agentName" autoComplete="name" placeholder="Your name" maxLength={100} required value={agentName} onChange={(event) => setAgentName(event.target.value)} />

            <div className="form-row">
              <div>
                <label className="field-label" htmlFor="showing-date">Date</label>
                <AnimatedSelect
                  label="Choose a showing date"
                  value={activeDate}
                  options={dateOptions}
                  onChange={setSelectedDate}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="showing-slot">Time slot</label>
                <AnimatedSelect
                  label="Choose a time slot"
                  value={String(activeSlotStart)}
                  options={formSlots.map((slot) => ({ value: String(slot.slotStart), label: slot.slotLabel }))}
                  onChange={(value) => setSlotStart(Number(value))}
                />
              </div>
            </div>

            <div className="booking-city"><span>City</span><strong>{CITIES[city].name}</strong><span className="booking-city-note">Set by your forecast selection</span></div>
            <button className="primary-button" type="submit" disabled={saving || formSlots.length === 0}>
              {saving ? <><span className="button-spinner" />Saving showing…</> : <>Save showing <span aria-hidden="true">→</span></>}
            </button>
            <p className="form-note">Weather can change. We’ll keep the forecast alongside your plan.</p>
          </form>
        </aside>
      </div>

      <section className="recommendations-section" aria-labelledby="recommendations-title">
        <div className="section-heading recommendation-heading">
          <div><p className="eyebrow">MAKE THE MOST OF THE WEEK</p><h2 id="recommendations-title">Best windows this week</h2></div>
        </div>
        {forecastLoading ? (
          <div className="loading-block"><span className="spinner" />Finding the best windows…</div>
        ) : topSlots.length ? (
          <>
            <div className="top-picks-grid">
              {topSlots.map((slot, index) => <TopPick key={`${slot.date}-${slot.slotStart}`} slot={slot} rank={index + 1} onChoose={() => planSlot(slot.date, slot.slotStart)} />)}
            </div>
            {rankedSlots.length > 3 && (
              <details className="all-rankings">
                <summary>See all {rankedSlots.length} ranked time windows</summary>
                <ol>
                  {rankedSlots.slice(3).map((slot, index) => (
                    <li key={`${slot.date}-${slot.slotStart}`}>
                      <span className="ranking-number">{index + 4}</span>
                      <span className="ranking-date">{slot.date === torontoDate() ? 'Today' : formatDateLabel(slot.date)}</span>
                      <strong>{slot.slotLabel}</strong>
                      <ScorePill score={slot.score} label={slot.label} />
                      <span className="ranking-reason">{slot.reason}</span>
                      <button type="button" className="text-button" onClick={() => planSlot(slot.date, slot.slotStart)}>Plan this time</button>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </>
        ) : (
          <div className="inline-empty">{forecastError ? 'Recommendations will appear when weather data is available.' : 'There are no rated showing windows in this forecast yet.'}</div>
        )}
      </section>

      <section className="saved-section" aria-labelledby="saved-title">
        <div className="section-heading saved-heading">
          <div><p className="eyebrow">YOUR TEAM’S PLAN</p><h2 id="saved-title">Upcoming showings <span className="count-badge">{showings.length}</span></h2></div>
          <button type="button" className="text-button saved-refresh" onClick={refreshSavedShowings}>Refresh list <span aria-hidden="true">↻</span></button>
        </div>
        {showingsError && <div className="notice notice-error" role="alert"><span>{showingsError}</span><button type="button" className="text-button" onClick={() => setShowingsReload((value) => value + 1)}>Try again</button></div>}
        {!showingsError && showings.some((showing) => showing.weatherState !== 'fresh') && (
          <div className="notice notice-warning" role="status">Some saved showings have stale or unavailable weather. Check the status shown on each card.</div>
        )}
        {showingsLoading ? (
          <div className="loading-block"><span className="spinner" />Loading your upcoming showings…</div>
        ) : showingsError ? null : showings.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon" aria-hidden="true">⌂</span>
            <h3>Your schedule is clear</h3>
            <p>Saved visits will appear here with the latest forecast for their time slot.</p>
          </div>
        ) : (
          <div className="showing-list">
            {showings.map((showing) => <ShowingCard key={showing.id} showing={showing} />)}
          </div>
        )}
      </section>

      <footer className="page-footer"><span>Showing Day Planner</span><span>Weather guidance for planning · Forecasts may change</span></footer>
    </main>
  );
}

function TopPick({ slot, rank, onChoose }: { slot: ScoredSlot; rank: number; onChoose: () => void }) {
  return (
    <article className="top-pick">
      <div className="top-pick-rank">0{rank}</div>
      <div className="top-pick-main">
        <span className="eyebrow">{slot.date === torontoDate() ? 'TODAY' : formatDateLabel(slot.date)}</span>
        <h3>{slot.slotLabel}</h3>
        <p>{slotSummary(slot)}</p>
      </div>
      <div className="top-pick-score"><strong>{slot.score}</strong><span>{slot.label}</span></div>
      <button type="button" className="pick-action" onClick={onChoose} aria-label={`Plan ${slot.date} ${slot.slotLabel}`}>Plan <span aria-hidden="true">↗</span></button>
    </article>
  );
}

function ShowingCard({ showing }: { showing: ShowingView }) {
  return (
    <article className="showing-card">
      <div className="showing-date-block"><span>{showing.dayLabel.split(',')[0]}</span><strong>{showing.dayLabel.split(', ')[1]}</strong><small>{showing.slotLabel}</small></div>
      <div className="showing-main">
        <div className="showing-title-row"><h3>{showing.address}</h3><WeatherBadge state={showing.weatherState} fetchedAt={showing.weatherFetchedAt} location={showing.cityName} /></div>
        <p className="showing-byline">{showing.cityName} <span aria-hidden="true">·</span> Agent {showing.agentName}</p>
        <div className="showing-weather-row">
          {showing.current ? <><ScorePill score={showing.current.score} label={showing.current.label} /><span>{showing.current.reason}</span></> : <span className="muted">Forecast details are not available for this time.</span>}
          {showing.warning && <strong className={`warning-copy warning-${showing.warning.level}`}>{showing.warning.message}</strong>}
        </div>
        {showing.weatherState !== 'unavailable' && showing.weatherFetchedAt && <p className="updated-at">Forecast updated {formatTimestamp(showing.weatherFetchedAt)} {showing.cityName} local time</p>}
      </div>
      <div className="booked-score"><span>When booked</span><strong>{showing.booked.score === null ? '—' : showing.booked.score}</strong><small>{showing.booked.score === null ? 'No baseline' : 'score'}</small></div>
    </article>
  );
}
