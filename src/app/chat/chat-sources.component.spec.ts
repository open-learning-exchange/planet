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
});
