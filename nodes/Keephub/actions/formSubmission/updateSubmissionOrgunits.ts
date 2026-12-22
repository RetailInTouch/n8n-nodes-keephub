import type { INodeExecutionData, IDataObject, IExecuteFunctions, JsonObject } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { apiRequest, validateMongoId } from '../../utils/helpers';

export const description = {
	displayName: 'Update Form Submission Orgunit',
	name: 'updateSubmissionOrgunits',
	action: 'Update form submission orgunit',
	description: 'Update the organizational units of a form submission',
};

function hasSameIds(actual: unknown, expected: string[]): boolean {
	if (!Array.isArray(actual)) return false;
	const actualIds = new Set(actual.map(String));
	const expectedIds = new Set(expected);
	return actualIds.size === expectedIds.size && [...expectedIds].every((id) => actualIds.has(id));
}

/**
 * Reads orgunit IDs from comma-separated text or from a list, whose entries may
 * hold comma-separated text too. Returns undefined when any value is not usable
 * as an ID, because a wrong value would replace the submission's real orgunits.
 */
function parseOrgunitIds(input: unknown): string[] | undefined {
	const entries = Array.isArray(input) ? input : [input];
	const isId = (entry: unknown) =>
		typeof entry === 'number' || (typeof entry === 'string' && entry.trim() !== '');

	if (Array.isArray(input) ? !entries.every(isId) : typeof input !== 'string' && !isId(input)) {
		return undefined;
	}

	return entries
		.flatMap((entry) => String(entry).split(','))
		.map((id) => id.trim())
		.filter((id) => id.length > 0);
}

export async function execute(
	this: IExecuteFunctions,
	item: INodeExecutionData,
	index: number,
): Promise<INodeExecutionData[]> {
	const formSubmissionId = this.getNodeParameter('formSubmissionId', index) as string;
	const newOrgunitIds = this.getNodeParameter('newOrgunitId', index);

	validateMongoId.call(this, formSubmissionId, 'Form Submission ID', index);

	const orgunitArray = parseOrgunitIds(newOrgunitIds);

	if (!orgunitArray) {
		throw new NodeOperationError(
			this.getNode(),
			"'New Orgunit ID(s)' must contain only orgunit IDs",
			{
				description:
					'Use comma-separated IDs, or an expression that returns a list of IDs. Objects and empty list entries are not accepted.',
				itemIndex: index,
			},
		);
	}

	if (orgunitArray.length === 0) {
		throw new NodeOperationError(this.getNode(), 'At least one Orgunit ID must be provided', {
			itemIndex: index,
		});
	}

	const formSubmission = (await apiRequest.call(
		this,
		'GET',
		`/formvalues/${formSubmissionId}`,
	)) as IDataObject;

	const contentRef =
		formSubmission.contentRef instanceof Object
			? (formSubmission.contentRef as IDataObject)._id
			: formSubmission.contentRef;

	// Keephub 2.7+ refuses Mongo operators such as $set in PATCH bodies, so the
	// field is sent as-is. contentRef and values are required by the API's form validation.
	let patched: IDataObject;
	try {
		patched = await apiRequest.call(this, 'PATCH', `/formvalues/${formSubmissionId}`, {
			contentRef,
			values: formSubmission.values,
			orgunitsOfCreator: orgunitArray,
		});
	} catch (error) {
		// Keephub answers a missing permission with a generic 400 that names the field.
		if ((error as NodeApiError).description?.includes('orgunitsOfCreator may not be patched')) {
			throw new NodeOperationError(
				this.getNode(),
				'This Keephub account is not allowed to change submission orgunits',
				{
					description: 'Give the account the formvalues.admin permission in Keephub.',
					itemIndex: index,
				},
			);
		}
		throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: index });
	}

	// Keephub versions before 2.7 answer 200 but silently drop orgunitsOfCreator,
	// so a successful response alone does not prove the change was saved.
	const saved = Array.isArray(patched?.orgunitsOfCreator)
		? patched
		: ((await apiRequest.call(this, 'GET', `/formvalues/${formSubmissionId}`)) as IDataObject);

	if (!hasSameIds(saved?.orgunitsOfCreator, orgunitArray)) {
		throw new NodeOperationError(this.getNode(), 'The submission orgunits were not changed', {
			description:
				'Keephub accepted the request but kept the previous orgunits. This operation needs Keephub 2.7 or later.',
			itemIndex: index,
		});
	}

	return [
		{
			json: {
				success: true,
				message: 'Updated orgunitsOfCreator',
				orgunitsOfCreator: orgunitArray,
			},
			pairedItem: { item: index },
		},
	];
}
