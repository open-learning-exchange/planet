import { TestBed } from '@angular/core/testing';

import { ChatSourcesComponent } from './chat-sources.component';

describe('ChatSourcesComponent', () => {
  it('links web sources in a new tab and shows document pages as text', () => {
    const fixture = TestBed.createComponent(ChatSourcesComponent);
    fixture.componentRef.setInput('citations', [
      { title: 'Halves', url: 'https://example.org/halves' },
      { title: 'fractions.pdf', startPage: 4, endPage: 5 }
    ]);
    fixture.detectChanges();

    const links = fixture.nativeElement.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://example.org/halves');
    expect(links[0].target).toBe('_blank');
    expect(fixture.nativeElement.textContent).toContain('pp. 4–5');
  });

  it('shows three sources until opened, then a numbered list with site names', () => {
    const fixture = TestBed.createComponent(ChatSourcesComponent);
    const address = 'https://pi.example.org/a/long/address';
    fixture.componentRef.setInput('citations', [
      { title: 'One', url: 'https://one.example.org/a' },
      { title: 'fractions.pdf', startPage: 4, endPage: 4 },
      { title: address, url: address },
      { title: 'Four', url: 'https://four.example.org/b' }
    ]);
    fixture.detectChanges();

    const element = fixture.nativeElement;
    const toggle = element.querySelector('.sources-toggle');
    expect(element.querySelectorAll('.conversation-source')).toHaveLength(3);
    expect(element.textContent).not.toContain(address);
    expect(toggle.textContent).toContain('+1 more');

    toggle.click();
    fixture.detectChanges();

    const items = [ ...element.querySelectorAll('ol > li') ].map((item: HTMLElement) => item.textContent.replace(/\s+/g, ' ').trim());
    expect(items).toHaveLength(4);
    expect(items[0]).toContain('one.example.org');
    expect(items[2]).toBe('pi.example.org');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });
});
