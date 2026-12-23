import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	NodeConnectionTypes,
	NodeOperationError,
} from 'n8n-workflow';
import * as contentActions from './actions/content';
import * as formSubmissionActions from './actions/formSubmission/index';
import * as orgchartActions from './actions/orgchart/index';
import * as userActions from './actions/user';
import * as taskActions from './actions/task';
import * as storageActions from './actions/storage';
import { contentFields } from './descriptions/ContentDescription';
import { formSubmissionFields } from './descriptions/FormSubmissionDescription';
import { orgchartFields } from './descriptions/OrgchartDescription';
import { taskFields } from './descriptions/TaskDescription';
import { userFields } from './descriptions/UserDescription';
import { storageFields } from './descriptions/StorageDescription';

export class Keephub implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Keephub',
		name: 'keephub',
		icon: { light: 'file:Keephub.svg', dark: 'file:Keephub.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Interact with Keephub API',
		defaults: {
			name: 'Keephub',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'keephubBearerApi',
				required: true,
				displayOptions: {
					show: {
						authentication: ['bearerToken'],
					},
				},
			},
			{
				name: 'keephubLoginApi',
				required: true,
				displayOptions: {
					show: {
						authentication: ['loginCredentials'],
					},
				},
			},
		],
		properties: [
			{
				displayName: 'Authentication',
				name: 'authentication',
				type: 'options',
				options: [
					{
						name: 'Bearer Token',
						value: 'bearerToken',
					},
					{
						name: 'Login Credentials',
						value: 'loginCredentials',
					},
				],
				default: 'bearerToken',
			},
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Content', value: 'content' },
					{ name: 'Form Submission', value: 'formSubmission' },
					{ name: 'Orgchart', value: 'orgchart' },
					{ name: 'Storage', value: 'storage' },
					{ name: 'Task Template', value: 'task' },
					{ name: 'User', value: 'user' },
				],
				default: 'content',
			},
			...contentFields,
			...formSubmissionFields,
			...orgchartFields,
			...storageFields,
			...taskFields,
			...userFields,
		],
		usableAsTool: true,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const operationMap = {
			content: {
				create: contentActions.createExecute,
				getById: contentActions.getByIdExecute,
				findByContentPool: contentActions.findByContentPoolExecute,
				findByGroup: contentActions.findByGroupExecute,
				findByOrgunit: contentActions.findByOrgunitExecute,
				updateById: contentActions.updateByIdExecute,
				delete: contentActions.deleteExecute,
				approveContent: contentActions.approveContentExecute,
				rejectContent: contentActions.rejectContentExecute,
			},
			formSubmission: {
				getFormSubmission: formSubmissionActions.getByIdExecute,
				getSubmitterDetails: formSubmissionActions.getSubmitterDetailsExecute,
				getSubmissionOrgunits: formSubmissionActions.getSubmissionOrgunitsExecute,
				updateSubmissionOrgunits: formSubmissionActions.updateSubmissionOrgunitsExecute,
				calculateResponseDuration: formSubmissionActions.calculateResponseDurationExecute,
				findByForm: formSubmissionActions.getByFormExecute,
			},
			orgchart: {
				getByExternalRef: orgchartActions.getByExternalRefExecute,
				getById: orgchartActions.getByIdExecute,
				getParent: orgchartActions.getParentExecute,
				getAncestors: orgchartActions.getAncestorsExecute,
				getChildren: orgchartActions.getChildrenExecute,
			},
			task: {
				getTask: taskActions.getByIdExecute,
				getTaskInstance: taskActions.getTaskInstanceExecute,
				getTemplateByTask: taskActions.getTemplateByTaskExecute,
				createTask: taskActions.createTaskExecute,
				getTaskProgress: taskActions.getTaskProgressExecute,
				getTaskStatusCounts: taskActions.getTaskStatusCountsExecute,
				deleteTask: taskActions.deleteTaskExecute,
				getTaskByOrgunit: taskActions.getByOrgunitExecute,
				approveTask: taskActions.approveTaskExecute,
				rejectTask: taskActions.rejectTaskExecute,
				sendTaskReminder: taskActions.sendTaskReminderExecute,
			},
			storage: {
				getSignedUrl: storageActions.getSignedUrlExecute,
			},
			user: {
				getById: userActions.getByIdExecute,
				findByLoginName: userActions.findByLoginNameExecute,
				findByGroup: userActions.findByGroupExecute,
				findByOrgunit: userActions.findByOrgunitExecute,
			},
		};

		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;

		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const handler = (operationMap as any)[resource]?.[operation];

		if (!handler) {
			throw new NodeOperationError(
				this.getNode(),
				`Unknown operation "${operation}" for resource "${resource}"`,
			);
		}

		for (let i = 0; i < items.length; i++) {
			try {
				const result = await handler.call(this, items[i], i);
				returnData.push(...result);
			} catch (error) {
				if (this.continueOnFail()) {
					// The reason goes into `error` itself: n8n merges this json over the input item
					// on the error output, so an extra key could overwrite the user's own data.
					const reason = (error as NodeOperationError).description;
					const message = error instanceof Error ? error.message : 'Unknown error';
					returnData.push({
						json: { error: reason && reason !== message ? `${message}: ${reason}` : message },
						pairedItem: { item: i },
					});
					continue;
				}
				// NodeOperationError's constructor returns the same instance unchanged
				// when `error` is already a NodeOperationError, so this also re-throws unwrapped.
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
