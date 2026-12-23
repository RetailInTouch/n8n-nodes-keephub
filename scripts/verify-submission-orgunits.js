/**
 * Runs the compiled Update Submission Orgunits operation against a stubbed
 * apiRequest: checks the PATCH body Keephub 2.7+ accepts (CORE-3867) and that
 * an update the API silently dropped is never reported as a success.
 *
 * Run after `npm run build`:  node scripts/verify-submission-orgunits.js
 */
const assert = require('assert');
const path = require('path');
const { NodeApiError } = require('n8n-workflow');

const DIST = path.join(__dirname, '..', 'dist', 'nodes', 'Keephub');
const helpers = require(path.join(DIST, 'utils', 'helpers.js'));

const ID = '63bd885034d0466d11073575';
const FORM = '699848533ab62d9d50409890';
const values = [{ ffId: 'a', value: 'yes' }];
let calls;
let stored;
let api;
let readBackError;

helpers.apiRequest = async function (method, endpoint, body) {
	calls.push({ method, endpoint, body });
	if (method === 'GET' && calls.length > 1 && readBackError) throw readBackError;
	if (method === 'GET') return { contentRef: { _id: FORM }, values, orgunitsOfCreator: stored };
	return api(body);
};

const { execute } = require(
	path.join(DIST, 'actions', 'formSubmission', 'updateSubmissionOrgunits.js'),
);

const { Keephub } = require(path.join(DIST, 'Keephub.node.js'));
const node = { name: 'Keephub', type: 'keephub', typeVersion: 1, parameters: {} };

// Same shape as the error n8n's httpRequest helper throws for a 400 response.
const apiError = (message) =>
	new NodeApiError(
		node,
		Object.assign(new Error('Request failed with status code 400'), {
			isAxiosError: true,
			response: { status: 400, data: { message } },
		}),
	);

const run = (newOrgunitId, patch) => {
	calls = [];
	stored = ['old'];
	api = patch;
	const params = { formSubmissionId: ID, newOrgunitId };
	return execute.call(
		{ getNodeParameter: (name) => params[name], getNode: () => node },
		{},
		0,
	);
};
const save = (body) => {
	stored = body.orgunitsOfCreator;
	return { orgunitsOfCreator: stored };
};

const cases = {
	'sends the plain field, without $set': async () => {
		const [out] = await run('root0001, root0067', save);
		assert.deepStrictEqual(calls[1], {
			method: 'PATCH',
			endpoint: `/formvalues/${ID}`,
			body: { contentRef: FORM, values, orgunitsOfCreator: ['root0001', 'root0067'] },
		});
		assert.strictEqual(calls.length, 2);
		assert.strictEqual(out.json.success, true);
	},
	'accepts reordered and duplicate IDs': async () => {
		await run('b,a,a', () => ({ orgunitsOfCreator: ['a', 'b'] }));
	},
	'reads the submission back when the response omits the field': async () => {
		await run('new', (body) => {
			save(body);
			return {};
		});
		assert.strictEqual(calls.length, 3);
	},
	'stays successful but unverified when the read-back fails': async () => {
		readBackError = new Error('503');
		try {
			const [out] = await run('new', () => ({}));
			assert.strictEqual(out.json.success, true);
			assert.strictEqual(out.json.verified, false);
			assert.strictEqual(out.json.verifyError, '503');
		} finally {
			readBackError = undefined;
		}
	},
	'throws when the API silently drops the field': async () => {
		await assert.rejects(
			run('new', () => ({ orgunitsOfCreator: ['old'] })),
			/were not changed/,
		);
		await assert.rejects(
			run('new', () => ({})),
			/were not changed/,
		);
	},
	'accepts a list from an expression': async () => {
		await run(['root0001', ' root0067 '], save);
		assert.deepStrictEqual(calls[1].body.orgunitsOfCreator, ['root0001', 'root0067']);
	},
	'splits comma-separated text inside a list': async () => {
		await run(['root0001, root0067', 'test0001'], save);
		assert.deepStrictEqual(calls[1].body.orgunitsOfCreator, ['root0001', 'root0067', 'test0001']);
	},
	'rejects values that are not IDs before calling the API': async () => {
		for (const bad of [{ id: 'a' }, [{ id: 'a' }], [undefined], [null], ['a', ''], null, undefined, true, NaN, Infinity, [NaN], '["a","b"]', '[object Object]', 'a,undefined', 'a,,c', 'a,']) {
			await assert.rejects(run(bad, save), /only orgunit IDs/, JSON.stringify(bad));
			assert.strictEqual(calls.length, 0);
		}
	},
	'explains a missing permission': async () => {
		await assert.rejects(
			run('new', () => {
				throw apiError('Field orgunitsOfCreator may not be patched. (preventChanges)');
			}),
			(e) => /not allowed/.test(e.message) && /formvalues\.admin/.test(e.description),
		);
	},
	'passes other API errors through with their reason': async () => {
		await assert.rejects(
			run('new', () => {
				throw apiError('Unknown orgunit');
			}),
			(e) => e.httpCode === '400' && e.description === 'Unknown orgunit',
		);
	},
	'keeps the reason in Continue On Fail output': async () => {
		calls = [];
		stored = ['old'];
		api = () => ({ orgunitsOfCreator: ['old'] });
		const params = {
			resource: 'formSubmission',
			operation: 'updateSubmissionOrgunits',
			formSubmissionId: ID,
			newOrgunitId: 'new',
		};
		const [[item]] = await new Keephub().execute.call({
			getInputData: () => [{ json: {} }],
			getNodeParameter: (name) => params[name],
			getNode: () => node,
			continueOnFail: () => true,
		});
		assert.match(item.json.error, /were not changed: .*2\.7 or later/);
		assert.deepStrictEqual(Object.keys(item.json), ['error']);
	},
	'rejects an empty orgunit list before calling the API': async () => {
		for (const empty of ['', ' , ', [], ['']]) {
			await assert.rejects(run(empty, save), /At least one Orgunit ID/);
			assert.strictEqual(calls.length, 0);
		}
	},
};

(async () => {
	let failures = 0;
	for (const [name, test] of Object.entries(cases)) {
		try {
			await test();
			console.log(`PASS  ${name}`);
		} catch (error) {
			failures++;
			console.log(`FAIL  ${name}\n      ${error.message}`);
		}
	}
	process.exit(failures ? 1 : 0);
})();
