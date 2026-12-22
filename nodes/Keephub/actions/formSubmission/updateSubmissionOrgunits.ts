import type { INodeExecutionData, IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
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

export async function execute(
	this: IExecuteFunctions,
	item: INodeExecutionData,
	index: number,
): Promise<INodeExecutionData[]> {
	const formSubmissionId = this.getNodeParameter('formSubmissionId', index) as string;
	const newOrgunitIds = this.getNodeParameter('newOrgunitId', index) as string;

	validateMongoId.call(this, formSubmissionId, 'Form Submission ID', index);

	const orgunitArray = newOrgunitIds
		.split(',')
		.map((id: string) => id.trim())
		.filter((id: string) => id.length > 0);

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
	const patched = (await apiRequest.call(this, 'PATCH', `/formvalues/${formSubmissionId}`, {
		contentRef,
		values: formSubmission.values,
		orgunitsOfCreator: orgunitArray,
	})) as IDataObject;

	// Keephub versions before 2.7 answer 200 but silently drop orgunitsOfCreator,
	// so a successful response alone does not prove the change was saved.
	const saved = Array.isArray(patched?.orgunitsOfCreator)
		? patched
		: ((await apiRequest.call(this, 'GET', `/formvalues/${formSubmissionId}`)) as IDataObject);

	if (!hasSameIds(saved?.orgunitsOfCreator, orgunitArray)) {
		throw new NodeOperationError(this.getNode(), 'The submission orgunits were not changed', {
			description:
				'Keephub accepted the request but kept the previous orgunits. This operation needs Keephub 2.7 or later and an account with the formvalues.admin or formvalues.system permission.',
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
