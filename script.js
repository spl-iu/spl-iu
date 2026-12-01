const form = document.querySelector('#check-form');
const input = document.querySelector('#url-input');
const error = document.querySelector('#form-error');
const result = document.querySelector('#result');
const resultTitle = document.querySelector('#result-title');
const resultDomain = document.querySelector('#result-domain');
const scoreElement = document.querySelector('#score');
const checksElement = document.querySelector('#checks');

function normalizeUrl(value) {
  const trimmed = value.trim();
  if (!trimmed) throw new Error('Bitte gib einen Link ein.');
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function isIpv4(hostname) {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
}

function hasDeceptivePattern(hostname) {
  const patterns = ['paypa1', 'micr0soft', 'g00gle', 'faceb00k', 'secure-', '-secure', 'login-', '-login'];
  return patterns.some((pattern) => hostname.includes(pattern));
}

function addCheck(label, detail, level = 'ok') {
  const row = document.createElement('div');
  row.className = `check ${level}`;

  const dot = document.createElement('span');
  dot.className = 'check-dot';
  dot.setAttribute('aria-hidden', 'true');

  const text = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = label;
  const description = document.createElement('div');
  description.textContent = detail;
  text.append(title, description);

  const status = document.createElement('span');
  status.className = 'check-status';
  status.textContent = level === 'ok' ? 'OK' : level === 'warning' ? 'PRÜFEN' : 'RISIKO';

  row.append(dot, text, status);
  checksElement.append(row);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  error.textContent = '';
  checksElement.replaceChildren();

  let url;
  try {
    url = new URL(normalizeUrl(input.value));
  } catch {
    error.textContent = 'Das ist keine gültige Webadresse.';
    result.hidden = true;
    return;
  }

  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    error.textContent = 'Bitte gib eine gültige HTTP- oder HTTPS-Adresse ein.';
    result.hidden = true;
    return;
  }

  const hostname = url.hostname.toLowerCase().replace(/^www\./, '');
  const labels = hostname.split('.');
  const isHttps = url.protocol === 'https:';
  const ipUrl = isIpv4(hostname);
  const deceptive = hasDeceptivePattern(hostname);
  const manySubdomains = labels.length > 4;
  const credentialsInUrl = Boolean(url.username || url.password);

  let score = 100;
  if (!isHttps) score -= 35;
  if (ipUrl) score -= 30;
  if (deceptive) score -= 25;
  if (manySubdomains) score -= 10;
  if (credentialsInUrl) score -= 20;
  score = Math.max(score, 0);

  result.hidden = false;
  scoreElement.textContent = `${score} %`;
  resultTitle.textContent = score >= 80 ? 'Keine einfachen Warnsignale' : score >= 55 ? 'Mit Vorsicht prüfen' : 'Erhöhtes Risiko';
  resultDomain.textContent = `Geprüfte Adresse: ${url.href}`;

  addCheck(
    'Verschlüsselte Verbindung',
    isHttps ? 'Die Adresse verwendet HTTPS. Das schützt die Verbindung, beweist aber nicht, dass die Website vertrauenswürdig ist.' : 'Die Adresse verwendet unverschlüsseltes HTTP.',
    isHttps ? 'ok' : 'danger'
  );
  addCheck(
    'Domainname',
    ipUrl ? 'Die Adresse zeigt direkt auf eine IP-Adresse statt auf einen üblichen Domainnamen.' : `Hostname: ${hostname}`,
    ipUrl ? 'warning' : 'ok'
  );
  addCheck(
    'Typische Täuschungsmuster',
    deceptive ? 'Der Name enthält ein einfaches Muster, das bei irreführenden Adressen vorkommen kann.' : 'Keine der eingebauten einfachen Muster gefunden. Das ist keine Prüfung gegen Phishingdatenbanken.',
    deceptive ? 'danger' : 'ok'
  );
  addCheck(
    'Adressstruktur',
    manySubdomains ? 'Viele Subdomain-Ebenen — prüfe sorgfältig, welche Domain tatsächlich zum Anbieter gehört.' : 'Keine ungewöhnlich tiefe Subdomain-Struktur erkannt.',
    manySubdomains ? 'warning' : 'ok'
  );
  if (credentialsInUrl) {
    addCheck('Anmeldeinformationen', 'Die Adresse enthält einen Benutzernamen oder ein Passwort. Öffne diesen Link nicht, bevor du ihn geprüft hast.', 'danger');
  }

  result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
