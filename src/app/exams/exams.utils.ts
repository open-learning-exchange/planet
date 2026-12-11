import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';

// Headings and instructions can come before the question and notes or lists after it; callers add the number
export const questionLabel = (markdownRenderService: MarkdownRenderService, body: unknown): string => {
  const html = markdownRenderService.render(typeof body === 'string' ? body : '');
  const blocks = Array.from(new DOMParser().parseFromString(html, 'text/html').body.children);
  const texts = blocks.map(block => block.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const text = texts.filter(block => /[?？؟]$/.test(block)).pop() ?? texts.pop() ?? '';
  return text.replace(/^\d+[.)]\s+/, '');
};
