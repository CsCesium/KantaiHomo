// Local Test has no system URL parser. Interceptor only reads these three fields.
class TestURL {
  hostname: string;
  pathname: string;
  search: string;

  constructor(value: string) {
    const match = /^https?:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/.exec(value);
    if (!match) throw new Error('Expected an HTTP URL');
    this.hostname = match[1];
    this.pathname = match[2] || '/';
    this.search = match[3] || '';
  }
}

class URLParser {
  parseURL(value: string): TestURL {
    return new TestURL(value);
  }
}

class UrlModule {
  URL: URLParser = new URLParser();
}

export default new UrlModule();
