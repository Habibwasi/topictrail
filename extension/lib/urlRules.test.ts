import { describe, expect, test } from 'vitest';
import {
  articleSourceUrl,
  isArticleUrlAllowed,
  isSearchResultPage,
  isYouTubeHost,
  MAX_SOURCE_URL,
  SEARCH_RESULT_PAGES,
} from './urlRules';

// BAC-49: URL rules for articles.
describe('articleSourceUrl (R-13)', () => {
  test('strips query and fragment', () => {
    expect(articleSourceUrl('https://ex.com/a/b?utm=1#top', null)).toBe('https://ex.com/a/b');
    expect(articleSourceUrl('http://ex.com/', null)).toBe('http://ex.com/');
  });

  test('uses a same-origin absolute canonical, ignores any other', () => {
    expect(articleSourceUrl('https://ex.com/a/b?x=1', 'https://ex.com/a')).toBe('https://ex.com/a');
    expect(articleSourceUrl('https://ex.com/a/b', 'https://ex.com/a?ref=2#c')).toBe('https://ex.com/a');
    expect(articleSourceUrl('https://ex.com/a/b', 'https://other.com/a')).toBe('https://ex.com/a/b');
    expect(articleSourceUrl('https://ex.com/a/b', 'http://ex.com/a')).toBe('https://ex.com/a/b');
    expect(articleSourceUrl('https://ex.com/a/b', '/a')).toBe('https://ex.com/a/b');
    expect(articleSourceUrl('https://ex.com/a/b', 'javascript:alert(1)')).toBe('https://ex.com/a/b');
  });

  test('non-web URLs and URLs too long after normalization give null', () => {
    expect(articleSourceUrl('ftp://ex.com/a', null)).toBeNull();
    expect(articleSourceUrl('file:///tmp/a.html', null)).toBeNull();
    expect(articleSourceUrl('chrome://settings', null)).toBeNull();
    expect(articleSourceUrl('not a url', null)).toBeNull();
    const base = 'https://ex.com/';
    expect(articleSourceUrl(base + 'a'.repeat(MAX_SOURCE_URL - base.length), null)).toHaveLength(MAX_SOURCE_URL);
    expect(articleSourceUrl(base + 'a'.repeat(MAX_SOURCE_URL - base.length + 1), null)).toBeNull();
    // A long query alone doesn't matter: it is stripped first.
    expect(articleSourceUrl(`${base}a?q=${'x'.repeat(3000)}`, null)).toBe('https://ex.com/a');
  });
});

describe('isYouTubeHost (R-2, Decision 6)', () => {
  test('youtube.com and its subdomains only', () => {
    for (const host of ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'WWW.YouTube.com']) {
      expect(isYouTubeHost(host)).toBe(true);
    }
    expect(isYouTubeHost('notyoutube.com')).toBe(false);
    expect(isYouTubeHost('youtube.com.evil.example')).toBe(false);
  });
});

describe('isSearchResultPage (R-3, Decision 7)', () => {
  test.each([
    'https://www.google.com/search?q=x',
    'https://www.google.de/search?q=x',
    'https://google.co.uk/search?q=x',
    'https://www.bing.com/search?q=x',
    'https://duckduckgo.com/?q=x',
    'https://search.yahoo.com/search?p=x',
    'https://search.yahoo.com/search;_ylt=abc?p=x',
    'https://www.ecosia.org/search?q=x',
    'https://www.startpage.com/sp/search?query=x',
    'https://www.startpage.com/do/search?query=x',
    'https://search.brave.com/search?q=x',
  ])('%s is a search-result page', (url) => {
    expect(isSearchResultPage(url)).toBe(true);
  });

  test.each([
    'https://www.google.com/maps',
    'https://duckduckgo.com/about',
    'https://duckduckgo.com/',
    'https://www.bing.com/maps',
    'https://www.google.com.evil.example/search?q=x',
    'https://example.com/search?q=x',
  ])('%s is not', (url) => {
    expect(isSearchResultPage(url)).toBe(false);
  });

  test('the list is one exported constant', () => {
    expect(SEARCH_RESULT_PAGES.length).toBeGreaterThanOrEqual(8);
  });
});

describe('isArticleUrlAllowed (R-2, Decision 10)', () => {
  const own = ['https://app.topictrail.eu', 'https://api.topictrail.eu', 'https://topictrail.firebaseapp.com'];
  test('false for excluded hosts, never-captured paths, YouTube, search pages and our own origins', () => {
    expect(isArticleUrlAllowed('https://blog.ex.com/a', ['ex.com'], own)).toBe(false);
    expect(isArticleUrlAllowed('https://ex.com/a', ['ex.com'], own)).toBe(false);
    expect(isArticleUrlAllowed('https://ex.com/login/x', [], own)).toBe(false);
    expect(isArticleUrlAllowed('https://music.youtube.com/a', [], own)).toBe(false);
    expect(isArticleUrlAllowed('https://www.google.com/search?q=x', [], own)).toBe(false);
    expect(isArticleUrlAllowed('https://app.topictrail.eu/topics', [], own)).toBe(false);
    expect(isArticleUrlAllowed('https://api.topictrail.eu/v1/items', [], own)).toBe(false);
    expect(isArticleUrlAllowed('https://topictrail.firebaseapp.com/__/auth/handler', [], own)).toBe(false);
    expect(isArticleUrlAllowed('chrome://settings', [], own)).toBe(false);
  });

  test('true for an ordinary article', () => {
    expect(isArticleUrlAllowed('https://ex.com/2026/11/a-post', [], own)).toBe(true);
    expect(isArticleUrlAllowed('https://topictrail.eu/blog', [], own)).toBe(true);
  });
});
