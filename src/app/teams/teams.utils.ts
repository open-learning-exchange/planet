import { CurrencyPipe } from '@angular/common';
import type { ChartOptions } from 'chart.js';
import { isAssociatedAccount } from '@shared/ui/avatar.component';

const memberNameCompare = (member1, member2) => {
  const memberName = (member) =>
    (member.userDoc && member.userDoc.doc.lastName) || (member.userId || '').split(':')[1] || member.userId || '';
  return memberName(member1).localeCompare(memberName(member2));
};

export const memberCompare = (member1, member2) => member1.userId === member2.userId && member1.userPlanetCode === member2.userPlanetCode;

export const memberAvatarAttachment = (member, localPlanetCode: string) =>
  isAssociatedAccount(member?.userId) || (member?.userPlanetCode && member.userPlanetCode !== localPlanetCode) ?
    member.attachmentDoc?._attachments?.img :
    member?.userDoc?.doc?._attachments?.img;

export const requestDateCompare = (request1, request2) =>
  (request1.createdDate || 0) - (request2.createdDate || 0) ||  (request1.userId || '').localeCompare(request2.userId || '');

export const enterpriseJoinAgreement = () =>
  $localize`By requesting to join, you agree to follow this \
enterprise's rules and guidelines.`;

export const memberSort = (member1, member2, leader) => memberCompare(member1, leader) ?
  -1 :
  memberCompare(member2, leader) ?
    1 :
    memberNameCompare(member1, member2);

export const convertUtcDate = (date) => {
  const dateObj = new Date(date);
  return date ? new Date(dateObj.getUTCFullYear(), dateObj.getUTCMonth(), dateObj.getUTCDate()) : undefined;
};

export const financeChartOptions = (localeId: string, currency: { code?: string, symbol?: string }, digitsInfo?: string): ChartOptions => {
  const pipe = new CurrencyPipe(localeId);
  const format = (value: number, digits: string) => pipe.transform(value, currency.code, currency.symbol, digits);
  return {
    scales: { y: { ticks: { callback: value => format(+value, '1.0-2') } } },
    plugins: { tooltip: { callbacks: {
      // Chart.js joins a two-line label with a comma in the tooltip title, so the title takes the label's lines as they are
      title: ([ item ]) => item.chart.data.labels[item.dataIndex] as string | string[],
      label: ({ dataset, parsed }) => `${dataset.label}: ${format(parsed.y, digitsInfo)}`
    } } }
  };
};
