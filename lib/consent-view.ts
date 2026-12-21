import { giveConsent } from './consent';
import { icon, type IconName } from './icons';
import { el } from './ui';

const POINTS: Array<[IconName, string, string]> = [
  [
    'device',
    'Stored on this device',
    'The title, address and visit times of pages in your history, and of pages you open from now on. Banking, mail, health and sign-in pages are skipped by default.',
  ],
  [
    'sparkles',
    'Sent to your AI provider when you ask',
    'Your question and the pages and sites that help answer it: title, site and path, and when and how often you visited. Saved page text too, if you turn that on. It goes to the provider whose key you add, DeepSeek unless you change it.',
  ],
  [
    'shield',
    'Never sent to us',
    'odieus has no server, no account and no tracking. You can delete the copy in Settings, and removing odieus deletes everything.',
  ],
];

/** The question itself, shown by the welcome tab and by the side panel. */
export function consentView(decline: () => void): HTMLElement {
  const agree = el('button', 'btn', 'Agree and copy my history');
  agree.id = 'agree';
  agree.type = 'button';
  agree.addEventListener('click', () => void giveConsent());
  const notNow = el('button', 'btn outline', 'Not now');
  notNow.id = 'notNow';
  notNow.type = 'button';
  notNow.addEventListener('click', decline);

  const policy = el('a', '', 'Privacy policy');
  policy.href = 'https://odieus.com/privacy';
  policy.target = '_blank';
  policy.rel = 'noopener noreferrer';

  return el(
    'div',
    'consent',
    el('h1', '', 'Let odieus copy your browsing history?'),
    el('p', 'muted', 'It searches a copy kept on this device. Nothing is copied until you agree.'),
    el('ul', '', ...POINTS.map(([i, title, text]) => el('li', '', icon(i, 16), el('div', '', el('strong', '', title), el('p', 'muted', text))))),
    el('div', 'consent-actions', agree, notNow),
    el('p', 'consent-policy muted', policy),
  );
}
