import './index.css';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Activity, SportFilter } from '@/types';
import {
  useFilteredActivities,
  getAvailableYears,
  getActivityData,
} from '@/hooks/useActivities';
import { getActivityIndex, parseYear } from '@/core/activityIndex';
import { useTheme } from '@/hooks/useTheme';
import { useLocale } from '@/hooks/useLocale';
import { Header } from '@/components/Header';
import { StatsCards } from '@/components/StatsCards';
import { ContributionHeatmap } from '@/components/ContributionHeatmap';
import { ActivityLog } from '@/components/ActivityLog';
import { RouteMap } from '@/components/RouteMap';
import { CalendarWidget } from '@/components/CalendarWidget';
import { ProfileCard } from '@/components/ProfileCard';
import { PersonalBest } from '@/components/PersonalBest';
import { ChinaMap } from '@/components/ChinaMap';

const TracksPage = lazy(() =>
  import('@/components/TracksPage').then((module) => ({
    default: module.TracksPage,
  }))
);
const SummaryPage = lazy(() =>
  import('@/components/SummaryPage').then((module) => ({
    default: module.SummaryPage,
  }))
);

type Page = 'home' | 'tracks' | 'summary';
const pageFromPath = (): Page => {
  const rel = window.location.pathname
    .slice(import.meta.env.BASE_URL.length)
    .replace(/\/$/, '');
  return rel === 'summary' ? 'summary' : rel === 'tracks' ? 'tracks' : 'home';
};

const EMPTY_ACTIVITIES: Activity[] = [];

const SPORT_FILTER_TABS: { value: SportFilter; zh: string; en: string }[] = [
  { value: 'Run', zh: '跑步', en: 'Run' },
  { value: 'Walk', zh: '步行', en: 'Walk' },
  { value: 'Workout', zh: '训练', en: 'Workout' },
  { value: 'floor_climbing', zh: '爬楼', en: 'Stair Climb' },
];

function Dashboard() {
  const routeSectionRef = useRef<HTMLDivElement>(null);
  const activities = getActivityData() as Activity[];
  const { dark, toggle } = useTheme();
  const { t, locale } = useLocale();
  const [filter, setFilter] = useState<SportFilter>('all');
  const [year, setYear] = useState<number | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(
    null
  );
  const [selectedProvince, setSelectedProvince] = useState<string | null>(null);
  const [page, setPage] = useState<Page>(pageFromPath);

  useEffect(() => {
    const onPopState = () => setPage(pageFromPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((next: Page) => {
    window.history.pushState(
      null,
      '',
      `${import.meta.env.BASE_URL}${next === 'home' ? '' : next}`
    );
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const selectProvince = useCallback((province: string | null) => {
    setSelectedProvince(province);
    setSelectedActivity(null);
  }, []);

  const handleSetYear = useCallback((value: number | null) => {
    setYear(value);
    setSelectedActivity(null);
    setSelectedProvince(null);
  }, []);

  const handleFilterChange = useCallback(
    (next: SportFilter) => {
      setFilter(next);
      setSelectedActivity(null);
      setSelectedProvince(null);
      if (year !== null && next !== 'all') {
        const activitiesInYear = getActivityIndex(activities).byTypeAndYear.get(
          `${next}:${year}`
        );
        if (!activitiesInYear || activitiesInYear.length === 0) setYear(null);
      }
    },
    [activities, year]
  );

  const handleClearSelection = useCallback(() => {
    setSelectedActivity(null);
  }, []);

  const [currentYear] = useState(() => new Date().getFullYear());
  const activityIndex = getActivityIndex(activities);
  const visibleSportTabs = SPORT_FILTER_TABS.filter((tab) =>
    activityIndex.availableTypes.has(tab.value)
  );
  const years = useMemo(() => getAvailableYears(activities), [activities]);
  const filtered = useFilteredActivities(activities, filter, year);
  const sportActivities = useMemo(
    () =>
      filter === 'all'
        ? activities
        : (getActivityIndex(activities).byType.get(filter) ?? EMPTY_ACTIVITIES),
    [activities, filter]
  );
  const heatmapYear = year ?? years[0] ?? currentYear;

  const provinceFiltered = useMemo(() => {
    if (!selectedProvince) return filtered;
    return (
      getActivityIndex(filtered).byProvince.get(selectedProvince) ??
      EMPTY_ACTIVITIES
    );
  }, [filtered, selectedProvince]);

  const selectActivity = useCallback(
    (activity: Activity | null) => {
      if (activity && filter !== 'all' && activity.type !== filter) {
        setFilter('all');
      }
      setSelectedActivity(activity);
      if (activity) {
        setSelectedProvince(null);
        if (window.matchMedia('(max-width: 1023px)').matches) {
          requestAnimationFrame(() =>
            routeSectionRef.current?.scrollIntoView({
              block: 'start',
              behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
                .matches
                ? 'instant'
                : 'smooth',
            })
          );
        }
        const actYear = parseYear(activity.start_date_local);
        if (year !== null && actYear !== year) {
          setYear(actYear);
        }
      }
    },
    [year, filter]
  );

  const handleSummarySelectActivity = useCallback(
    (activity: Activity) => {
      navigate('home');
      setYear(null);
      selectActivity(activity);
    },
    [navigate, selectActivity]
  );

  const handleTracksBack = useCallback(() => {
    navigate('home');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [navigate]);

  return (
    <div
      className="dashboard min-h-screen bg-[var(--color-bg)]"
      data-filter={filter}
    >
      <Header
        dark={dark}
        toggleTheme={toggle}
        activities={activities}
        page={page}
        onNavigate={navigate}
      />

      <Suspense
        fallback={
          <main
            className="mx-auto flex min-h-[60vh] max-w-[1400px] items-center justify-center p-6 text-sm text-[var(--color-muted)]"
            role="status"
          >
            {t('loading')}
          </main>
        }
      >
        {page === 'summary' ? (
          <SummaryPage
            activities={activities}
            onSelectActivity={handleSummarySelectActivity}
          />
        ) : page === 'tracks' ? (
          <TracksPage
            activities={activities}
            dark={dark}
            filter={filter}
            onSelectActivity={selectActivity}
            onBack={handleTracksBack}
          />
        ) : (
          <main className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6 sm:py-6">
            <div
              role="group"
              aria-label={locale === 'zh' ? '运动类型筛选' : 'Sport filter'}
              className="mb-5 flex flex-wrap items-center gap-2"
            >
              <span className="mr-1 text-xs text-[var(--color-muted)]">
                {locale === 'zh' ? '运动类型' : 'Sport'}
              </span>
              <button
                type="button"
                aria-pressed={filter === 'all'}
                onClick={() => handleFilterChange('all')}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${filter === 'all' ? 'border-transparent bg-[var(--color-accent)] text-[var(--color-on-accent)]' : 'border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)]'}`}
              >
                {locale === 'zh' ? '全部' : 'All'}
              </button>
              {visibleSportTabs.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={filter === tab.value}
                  onClick={() => handleFilterChange(tab.value)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${filter === tab.value ? 'border-transparent bg-[var(--color-accent)] text-[var(--color-on-accent)]' : 'border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)]'}`}
                >
                  {locale === 'zh' ? tab.zh : tab.en}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_380px]">
              {/* Left column */}
              <div className="min-w-0 space-y-6 overflow-hidden">
                <StatsCards
                  activities={filtered}
                  allActivities={activities}
                  year={year}
                  filter={filter}
                  onSelectActivity={selectActivity}
                />
                <ContributionHeatmap
                  activities={sportActivities}
                  year={heatmapYear}
                  filter={filter}
                  onSelectActivity={selectActivity}
                />
                <ActivityLog
                  activities={filtered}
                  years={years}
                  year={year}
                  setYear={handleSetYear}
                  selectedActivity={selectedActivity}
                  onSelectActivity={selectActivity}
                  filter={filter}
                />
              </div>

              {/* Right column */}
              <div className="flex min-w-0 flex-col gap-6 overflow-hidden">
                <ProfileCard activities={activities} filter={filter} />
                <ChinaMap
                  activities={filtered}
                  filter={filter}
                  selectedProvince={selectedProvince}
                  onSelectProvince={selectProvince}
                />
                <div ref={routeSectionRef} className="scroll-mt-28">
                  <RouteMap
                    activities={provinceFiltered}
                    allActivities={sportActivities}
                    selectedActivity={selectedActivity}
                    dark={dark}
                    onClearSelection={handleClearSelection}
                  />
                </div>
                <PersonalBest
                  activities={sportActivities}
                  onSelectActivity={selectActivity}
                />
                <CalendarWidget
                  key={`${filter}:${year ?? 'all'}`}
                  selectedActivity={selectedActivity}
                  activities={filtered}
                  onSelectActivity={selectActivity}
                />
              </div>
            </div>
          </main>
        )}
      </Suspense>

      <footer className="border-t border-[var(--color-border)] py-6 text-center text-sm text-[var(--color-muted)]">
        &copy; {currentYear} Running Page 3.0
      </footer>
    </div>
  );
}

export default Dashboard;
