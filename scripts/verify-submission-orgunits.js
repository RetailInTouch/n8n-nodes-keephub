/**
 * Runs the compiled Update Submission Orgunits operation against a stubbed
 * apiRequest: checks the PATCH body Keephub 2.7+ accepts (CORE-3867) and that
 * an update the API silently dropped is never reported as a success.
 *
 * Run after `npm run build`:  node scripts/verify-submission-orgunits.js
 */
const assert = require('assert');
const path = require('path');

const DIST = path.join(__dirname, '..', 'dist', 'nodes', 'Keephub');
const helpers = require(path.join(DIST, 'utils', 'helpers.js'));

const ID = '63bd885034d0466d11073575';
const FORM = '699848533ab62d9d50409890';
const values = [{ ffId: 'a', value: 'yes' }];
let calls;
let stored;
let api;

helpers.apiRequest = async function (method, endpoint, body) {
	calls.push({ method, endpoint, body });
	if (method === 'GET') return { contentRef: { _id: FORM }, values, orgunitsOfCreator: stored };
	return api(body);
};

const { execute } = require(
	path.join(DIST, 'actions', 'formSubmission', 'updateSubmissionOrgunits.js'),
);

const run = (newOrgunitId, patch) => {
	calls = [];
	stored = ['old'];
	api = patch;
	const params = { formSubmissionId: ID, newOrgunitId };
	return execute.call(
		{ getNodeParameter: (name) => params[name], getNode: () => ({ name: 'Keephub' }) },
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
	'rejects an empty orgunit list before calling the API': async () => {
		await assert.rejects(run(' , ', save), /At least one Orgunit ID/);
		assert.strictEqual(calls.length, 0);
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
