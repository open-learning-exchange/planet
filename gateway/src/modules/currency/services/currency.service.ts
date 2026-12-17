import { Request, Response } from 'express';

import { teamsDB } from '../../../config/couch.config';
import { getKeys } from '../../../services/keys.service';

export const CURRENCY_PROVIDER = 'openexchangerates';

/**
 * Interface for transaction documents in CouchDB
 */
export interface TransactionDoc {
  _id?: string;
  _rev?: string;
  docType: 'transaction';
  teamId: string;
  teamType: string;
  teamPlanetCode: string;
  type: 'credit' | 'debit';
  amount: number;
  date: number;
  description: string;
  status?: string;
  receiptImages?: any;
  _attachments?: any;
}

// See https://docs.openexchangerates.org/reference/historical-json
const OPENEXCHANGERATES_MIN_YEAR = 1999;

const isValidDate = (dateString: string): boolean => {

  const dateObject = new Date(dateString);

  if (dateString === 'Invalid Date' || dateObject.valueOf() > Date.now()) {
    return false;
  }

  const [ year ]: number[] = dateString.split('-').map((v) => parseInt(v, 10));

  if (year < OPENEXCHANGERATES_MIN_YEAR) {
    return false;
  }

  return true;

};

export type CurrencyParams = { timestamp?: string };

const timestampToDateString = (timestamp: string | number) => {
  const parsedTimestamp = typeof timestamp === 'string' ? parseInt(timestamp, 10) : timestamp;

  const dateObject = new Date(parsedTimestamp);
  // Use Chinese locale because that matches closest to YYYY-MM-DD used in the API
  return dateObject.toLocaleDateString('zh-CN', {
    'timeZone': 'UTC',
    'year':'numeric',
    'month': '2-digit',
    'day': '2-digit'
  }).replace(/\//g, '-');
};

const fetchCurrencyRate = async (date: string) => {

  if (!isValidDate(date)) {
    return {
      'error': 'Invalid date',
      'description': 'Number must parse to valid date after 1st January 1999 and before current time'
    };
  }

  const key = (await getKeys('currency'))[CURRENCY_PROVIDER];
  if (!key) {
    return { 'status': 401, 'error': 'Service Not Configured', 'description': 'The exchange rate provider is not configured' };
  }

  try {
    const apiResponse = await fetch(`https://openexchangerates.org/api/historical/${date}.json?app_id=${key}&symbols=GTQ`);
    const data = await apiResponse.json();
    return {
      ...data,
      date
    };
  } catch (error: any) {
    // Do not throw error here so transactions can be updated even if currency service unavailable/errors
    return error.error ? error : { 'status': 502, 'error': error.cause?.code || 'fetch failed', 'description': error.message };
  }
};

export const getCurrencyRate = async (req: Request<CurrencyParams>, res: Response) => {

  const { timestamp } = req.params;

  const dateString = timestampToDateString(timestamp || Date.now());

  const response = await fetchCurrencyRate(dateString);
  if (response.error) {
    // See https://docs.openexchangerates.org/reference/errors for error format from API
    return res.status(response.status || 400).json({
      'error': response.message || response.error,
      'message': response.description || response.message || 'Request to currency exchange API failed.'
    });
  }
  return res.status(200).json({
    'status': 'Success',
    'data': response
  });

};

/**
 * Validates transaction data
 */
const validateTransaction = (data: any): void => {
  const requiredFields = [ 'teamId', 'teamType', 'teamPlanetCode', 'type', 'amount', 'date', 'description' ];

  for (const field of requiredFields) {
    if (data[field] === undefined || data[field] === null) {
      throw new Error(`Missing required field: ${field}`);
    }
  }

  if (data.type !== 'credit' && data.type !== 'debit') {
    throw new Error('Invalid transaction type. Must be "credit" or "debit"');
  }

  if (typeof data.amount !== 'number' || data.amount < 0) {
    throw new Error('Amount must be a non-negative number');
  }

  if (typeof data.date !== 'number' || isNaN(data.date)) {
    throw new Error('Date must be a valid timestamp');
  }
};

/**
 * Create or update a transaction document in CouchDB
 * @param req - Express request with transaction data
 * @param res - Express response
 */
export const submitTransaction = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      teamId,
      teamType,
      teamPlanetCode,
      type,
      description,
      amount,
      date,
      status,
      _attachments,
      'exchangeRate': existingExchangeRate,
      _id,
      _rev
    } = req.body;

    validateTransaction(req.body);

    const dateString = timestampToDateString(date);

    const keys = await getKeys('currency');
    const key = keys[CURRENCY_PROVIDER];
    const exchangeRate = existingExchangeRate && !existingExchangeRate.error && existingExchangeRate.date === dateString ?
      existingExchangeRate :
      key ?
        await fetchCurrencyRate(dateString) :
        undefined;

    const transactionDoc: TransactionDoc = {
      'docType': 'transaction',
      teamId,
      teamType,
      teamPlanetCode,
      type,
      'amount': Number(amount),
      'date': Number(date),
      description,
      _attachments,
      _id,
      _rev,
      ...(exchangeRate ? { exchangeRate } : {}),
      ...(status ? { status } : {}),
      // _attachments will be set by the caller if needed
    };

    // Save document to CouchDB
    const response = await teamsDB.insert(transactionDoc);

    res.status(201).json({
      'status': 'Success',
      'couchDBResponse': response
    });
  } catch (error: any) {

    const errorStatus = error.status || error.statusCode;

    if (errorStatus === 404) {
      res.status(404).json({
        'error': 'Not Found',
        'message': 'Team document not found'
      });
    } else if (errorStatus === 409) {
      res.status(409).json({
        'error': 'Conflict',
        'message': 'Document update conflict. Please refresh and try again.'
      });
    } else {
      res.status(500).json({
        'error': 'Internal Server Error',
        'message': error.description || error.message || 'Failed to save transaction'
      });
    }
  }
};

