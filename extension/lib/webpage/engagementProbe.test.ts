import { describe, expect, it } from 'vitest';
import { EngagementProbe, PROVISIONAL_RULE } from './engagementProbe';

describe('BAC-9 isolated engagement probe', () => {
  it('counts visible active time only after direct activity and stops at the idle cutoff', () => {
    const probe = new EngagementProbe({ ...PROVISIONAL_RULE, idleAfterSeconds: 10 }, 0);
    expect(probe.sample(20_000).activeDwellSeconds).toBe(0);
    probe.recordActivity(20_000);
    expect(probe.sample(30_000).activeDwellSeconds).toBe(10);
    expect(probe.sample(45_000)).toMatchObject({ activeDwellSeconds: 10, idle: true });
    probe.recordActivity(45_000);
    expect(probe.sample(50_000).activeDwellSeconds).toBe(15);
  });

  it('excludes hidden time and can resume only while activity remains recent', () => {
    const probe = new EngagementProbe({ ...PROVISIONAL_RULE, idleAfterSeconds: 30 }, 0);
    probe.recordActivity(0);
    probe.setVisible(false, 5_000);
    probe.setVisible(true, 25_000);
    expect(probe.sample(30_000).activeDwellSeconds).toBe(10);
    probe.setVisible(false, 31_000);
    probe.setVisible(true, 60_000);
    expect(probe.sample(70_000)).toMatchObject({ activeDwellSeconds: 10, idle: true });
  });

  it('qualifies exactly on configurable dwell and scroll boundaries and retains the rule version', () => {
    const probe = new EngagementProbe({
      version: 'test-v1', minimumDwellSeconds: 2, minimumScrollDepth: 0.25, idleAfterSeconds: 5,
    }, 0);
    probe.recordActivity(0);
    probe.recordScroll(25, 100, 200, 1_000);
    expect(probe.sample(1_999).qualified).toBe(false);
    expect(probe.sample(2_000)).toMatchObject({ qualified: true, ruleVersion: 'test-v1', scrollDepthRatio: 0.25 });
  });

  it('counts a window-fitting page as fully scrolled and a document shrink cannot inflate depth', () => {
    const probe = new EngagementProbe({ ...PROVISIONAL_RULE, minimumDwellSeconds: 0 }, 0);
    expect(probe.sample(0).scrollDepthRatio).toBeNull();
    probe.recordScroll(0, 600, 500, 0);
    expect(probe.sample(0)).toMatchObject({ scrollDepthRatio: 1, qualified: true });

    const grown = new EngagementProbe({ ...PROVISIONAL_RULE, minimumDwellSeconds: 0 }, 0);
    grown.recordScroll(300, 600, 1_800, 1);
    expect(grown.sample(1).scrollDepthRatio).toBe(0.25);
    grown.recordScroll(300, 600, 800, 2);
    expect(grown.sample(2).scrollDepthRatio).toBe(0.25);
    grown.recordScroll(301, 600, 800, 3);
    expect(grown.sample(3).scrollDepthRatio).toBeLessThan(0.3);
  });

  it('updates geometry without crediting depth, and uses the defaults from BAC-7', () => {
    expect(PROVISIONAL_RULE.version).toBe('web-dwell-scroll-v2');
    const probe = new EngagementProbe({ ...PROVISIONAL_RULE, minimumDwellSeconds: 0 }, 0);
    probe.recordGeometry(0, 600, 500, 0);
    expect(probe.sample(0).scrollDepthRatio).toBe(1);
    probe.recordGeometry(2_000, 600, 4_600, 1_000);
    expect(probe.sample(1_000)).toMatchObject({ scrollDepthRatio: 0, qualified: false });
    probe.recordScroll(3_000, 600, 4_600, 2_000);
    expect(probe.sample(2_000).scrollDepthRatio).toBe(0.75);
    expect(probe.scrollTrace().map((s) => s.positionRatio)).toEqual([1, 0.5, 0.75]);
  });

  it('TC-C04 (BAC-91): a page scrolled to the middle and left idle qualifies, but idle time adds no dwell', () => {
    const probe = new EngagementProbe({ ...PROVISIONAL_RULE }, 0);
    probe.recordGeometry(0, 800, 8_800, 0);
    // Scroll to the middle within 10 s, one wheel scroll per second (the adapter records the input, then the scroll).
    for (let second = 1; second <= 8; second += 1) {
      probe.recordActivity(second * 1_000);
      probe.recordScroll(second * 500, 800, 8_800, second * 1_000);
    }
    expect(probe.sample(8_000)).toMatchObject({ activeDwellSeconds: 7, scrollDepthRatio: 0.5, qualified: false });
    // Two minutes with the tab in front and no input: only the 30 s after the last input count.
    expect(probe.sample(30_999).qualified).toBe(false);
    expect(probe.sample(31_000).qualified).toBe(true);
    expect(probe.sample(128_000)).toMatchObject({ activeDwellSeconds: 37, idle: true, qualified: true });
  });

  it('bounds scroll depth and rejects invalid configurable thresholds', () => {
    const probe = new EngagementProbe({ ...PROVISIONAL_RULE, minimumDwellSeconds: 0 }, 0);
    probe.recordScroll(5_000, 500, 1_000, 0);
    expect(probe.sample(0).scrollDepthRatio).toBe(1);
    expect(() => new EngagementProbe({ ...PROVISIONAL_RULE, minimumScrollDepth: 1.1 })).toThrow();
  });
});
