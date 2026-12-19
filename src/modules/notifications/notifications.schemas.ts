import { z } from 'zod';
import { asRecord } from '../../common/request-parsers.js';
import { withValidationMessage } from '../../common/schema-validation.pipe.js';
import {
  paginationSchema,
  queryText,
  optionalFilter,
  trimmedString,
  uuidField,
} from '../../common/request-fields.js';
import { ANNOUNCEMENT_TARGET_SCOPES } from './notifications.types.js';

export const publishAnnouncementSchema = withValidationMessage(
  z.preprocess(
    asRecord,
    z
      .object({
        title: trimmedString(120, '公告标题不能为空且不超过 120 个字符'),
        content: trimmedString(5000, '公告内容不能为空且不超过 5000 个字符'),
        category: z.preprocess(
          (value) =>
            typeof value === 'string' && value.trim()
              ? value.trim()
              : 'announcement',
          z.string().max(64, '通知分类长度不能超过 64 个字符'),
        ),
        // AI modified: only omission has a default. An invalid audience must never become a broadcast.
        targetScope: z
          .preprocess(
            (scope) => (typeof scope === 'string' ? scope.trim() : scope),
            z.enum(ANNOUNCEMENT_TARGET_SCOPES, {
              error: '请选择有效的发送范围',
            }),
          )
          .default('all'),
        targetIds: z
          .array(uuidField, { error: '请选择有效的发送目标' })
          .default([]),
        linkUrl: z.preprocess(
          (value) =>
            typeof value === 'string' && value.trim() ? value.trim() : null,
          z
            .string()
            .refine(
              (url) => url.startsWith('/') && url.length <= 255,
              '站内链接须以 / 开头且不超过 255 个字符',
            )
            .nullable(),
        ),
      })
      .superRefine((data, ctx) => {
        // AI modified: a missing or misspelled scope must not turn selected recipients into a broadcast.
        if (data.targetScope === 'all' && data.targetIds.length) {
          ctx.addIssue({
            code: 'custom',
            path: ['targetScope'],
            message: '已指定发送目标，请选择角色、部门或用户范围',
          });
        }
        if (data.targetScope !== 'all' && !data.targetIds.length) {
          ctx.addIssue({
            code: 'custom',
            path: ['targetIds'],
            message:
              data.targetScope === 'roles'
                ? '请至少选择一个目标角色'
                : data.targetScope === 'departments'
                  ? '请至少选择一个目标部门'
                  : '请至少选择一个目标用户',
          });
        }
      }),
  ),
  '公告参数校验未通过',
);
export type PublishAnnouncementPayload = z.infer<
  typeof publishAnnouncementSchema
>;

const announcementFilters = z.object({
  category: optionalFilter,
  keyword: optionalFilter,
});
export const announcementListSchema =
  paginationSchema().and(announcementFilters);
export type AnnouncementFilters = z.infer<typeof announcementListSchema>;
export const inboxSchema = announcementListSchema.and(
  z.object({
    status: queryText.transform((status) =>
      status === 'unread' || status === 'read' ? status : 'all',
    ),
  }),
);
export type InboxFilters = z.infer<typeof inboxSchema>;
export const recipientsSchema = paginationSchema().and(
  z.object({
    keyword: queryText.transform((keyword) => keyword?.trim()),
  }),
);
export type RecipientFilters = z.infer<typeof recipientsSchema>;
