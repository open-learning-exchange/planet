import { Request, Response } from 'express';

import { getKeys } from '../../../services/keys.service';

export const CURRENCY_PROVIDER = 'openexchangerates';

// See https://docs.openexchangerates.org/reference/historical-json
const OPENEXCHANGERATES_MIN_YEAR = 1999;

const isValidDate = (dateString: string, timestamp: number): boolean => {

  if (dateString === 'Invalid Date' || timestamp > Date.now()) {
    return false;
  }

  const [ year ]: number[] = dateString.split('-').map((v) => parseInt(v, 10));

  if (year < OPENEXCHANGERATES_MIN_YEAR) {
    return false;
  }

  return true;

};

export type CurrencyParams = { timestamp?: string };

export const getCurrencyRate = async (req: Request<CurrencyParams>, res: Response) => {

  const { timestamp } = req.params;
  const parsedTimestamp = timestamp ? parseInt(timestamp, 10) : Date.now();

  const dateObject = new Date(parsedTimestamp);
  // Use Chinese locale because that matches closest to YYYY-MM-DD used in the API
  const date = dateObject.toLocaleDateString('zh-CN', {
    'timeZone': 'UTC',
    'year':'numeric',
    'month': '2-digit',
    'day': '2-digit'
  }).replace(/\//g, '-');

  if (!isValidDate(date, parsedTimestamp)) {
    return res.status(400).json({
      'error': 'Invalid date',
      'message': 'Number must parse to valid date after 1st January 1999 and before current time'
    });
  }

  const key = (await getKeys('currency'))[CURRENCY_PROVIDER];
  if (!key) {
    return res.status(503).json({ 'error': 'Service Unavailable', 'message': 'The exchange rate provider is not configured' });
  }

  try {
    const apiResponse = await fetch(`https://openexchangerates.org/api/historical/${date}.json?app_id=${key}&symbols=GTQ`);
    const data = await apiResponse.json();
    if (data.error) {
      return res.status(data.status).json({
        'error': data.error,
        'message': data.description
      });
    }
    return res.status(200).json({
      'status': 'Success',
      data
    });
  } catch (e) {
    return res.status(400).json({
      'error': e,
      'message': 'Request to currency exchange API failed.'
    });
  }

};
