import { TagsService } from './tags.service';

describe('TagsService', () => {
  const service = new TagsService({} as any, {} as any);

  it('only fills a collection with its own subcollections', () => {
    const tags = [
      { _id: 'resources_art' },
      { _id: 'resources_artwork' },
      { _id: 'resources_art_music', attachedTo: 'resources_art' },
      { _id: 'resources_artwork_oil', attachedTo: 'resources_artwork' },
      { _id: 'resources_art_old', attachedTo: [ 'resources_art' ] }
    ];
    const subTagIds = tags.map(service.fillSubTags).map(tag => tag.subTags.map(sub => sub._id));

    expect(subTagIds).toEqual([ [ 'resources_art_music', 'resources_art_old' ], [ 'resources_artwork_oil' ], [], [], [] ]);
  });
});
