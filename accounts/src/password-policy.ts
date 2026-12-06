// Password rules (NIST SP 800-63B style): long enough, not absurdly long, not a well-known password.
// No "must contain a symbol" rules - length matters far more.

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 256;

// Very common passwords of 10+ characters (shorter ones already fail the length rule), from public
// breach-frequency lists, plus a few obvious ones for this app. Compared lower-cased.
const COMMON = new Set<string>([
  '1234567890', '0123456789', '0987654321', '9876543210', '12345678910', '123456789a', 'a123456789',
  '1234567890a', '123456789q', 'q123456789', '1234567891', '1234512345', '1122334455', '1212121212',
  '1111111111', '0000000000', '2222222222', '5555555555', '6666666666', '7777777777', '8888888888',
  '9999999999', '1231231231', '1234567899', '12345678900', '123123123123', '123456123456',
  '123456789012', '1234567890123', '12345678901234', '1q2w3e4r5t', '1q2w3e4r5t6y', '1qaz2wsx3edc',
  'q1w2e3r4t5', 'q1w2e3r4t5y6', 'zaq12wsxcde3', '1qazxsw23edc', 'qwertyuiop', 'qwertyuiop123',
  'qwerty1234', 'qwerty12345', 'qwerty123456', 'qwertyuiop1', 'qwertyqwerty', 'asdfghjkl1',
  'asdfghjkl;', 'asdfghjkl123', 'zxcvbnm123', 'zxcvbnm1234', 'qazwsxedc1', 'qazwsxedcrfv',
  'abcdefghij', 'abcdefghijk', 'abcdefghijkl', 'abcd123456', 'abc1234567', 'abcdef123456',
  'aaaaaaaaaa', 'password12', 'password123', 'password1234', 'password12345', 'password123!',
  'passw0rd123', 'p@ssword123', 'p@ssw0rd123', 'password!!', 'passwordpassword', 'mypassword',
  'mypassword1', 'mypassword123', 'newpassword', 'newpassword1', 'changeme123', 'changemenow',
  'letmein123', 'letmein1234', 'welcome123', 'welcome1234', 'welcome2024', 'welcome2025',
  'welcome2026', 'iloveyou12', 'iloveyou123', 'iloveyou1234', 'iloveyouiloveyou', 'sunshine12',
  'sunshine123', 'princess12', 'princess123', 'football12', 'football123', 'baseball12',
  'baseball123', 'basketball', 'basketball1', 'basketball123', 'superman123', 'batman1234',
  'starwars123', 'pokemon1234', 'dragon1234', 'monkey1234', 'master1234', 'master12345',
  'michael123', 'jennifer123', 'charlie123', 'jordan2323', 'liverpool1', 'liverpool123',
  'chelsea123', 'arsenal123', 'manchester', 'manchester1', 'manutd1234', 'barcelona1',
  'realmadrid', 'blink18218', 'trustno1234', 'computer123', 'internet123', 'administrator',
  'admin12345', 'admin123456', 'administrator1', 'adminadmin', 'rootroot123', 'testtest123',
  'test123456', 'test1234567', 'qwerty123!', 'zaq1zaq1zaq1', 'whatever123', 'freedom123',
  'shadow1234', 'ashley1234', 'michelle123', 'jessica123', 'daniel1234', 'soccer1234',
  'hockey1234', 'summer2024', 'summer2025', 'summer2026', 'winter2025', 'winter2026',
  'spring2026', 'autumn2026', 'january2026', 'december2026', 'unbelievable', 'qwertyuiopasdfghjkl',
  'poolmaster', 'poolmaster1', 'poolmaster123', 'poolmastercounter', 'poolmastercounter1',
  'poolcounter', 'poolcounter1', 'billiards1', 'billiards123', 'eightball8', '8ball8ball',
  '9ball9ball', 'straightpool', 'scoreboard', 'scoreboard1',
]);

const SEQUENCES = ['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiopasdfghjklzxcvbnm'];

function isTrivialPattern(lower: string): boolean {
  const chars = [...lower];
  // One character repeated (aaaaaaaaaa) or a short chunk repeated (abcabcabca, 12121212...).
  for (let size = 1; size <= 4; size++) {
    const chunk = chars.slice(0, size).join('');
    if (chunk.repeat(Math.ceil(chars.length / size)).slice(0, lower.length) === lower) return true;
  }
  // A straight run of a common sequence, forwards or backwards.
  for (const seq of SEQUENCES) {
    const rev = [...seq].reverse().join('');
    if (seq.includes(lower) || rev.includes(lower)) return true;
  }
  return false;
}

/** Returns null if the password is acceptable, otherwise a plain-English reason. */
export function passwordProblem(password: string, context: { email?: string | null } = {}): string | null {
  const length = [...password].length; // code points, so an emoji counts once
  if (length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  const lower = password.normalize('NFKC').toLowerCase();
  if (COMMON.has(lower) || isTrivialPattern(lower)) {
    return 'That password is too common or too easy to guess. Try a longer phrase of a few unrelated words.';
  }
  const email = context.email?.toLowerCase();
  if (email && (lower === email || lower === email.split('@')[0])) {
    return 'Your password must not be your email address.';
  }
  return null;
}
