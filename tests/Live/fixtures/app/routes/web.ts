import { Route, view } from '@orieljs/framework'
import { YearlyReport } from '../../../support/lazy'
import { Styled } from '../../../support/styled'
import { ProfilePhoto } from '../../../support/uploads'
import Counter from '../app/Live/Counter'
import CreatePost from '../app/Live/Posts/CreatePost'

Route.get('/counter', Counter).name('counter')
Route.get('/posts/create', CreatePost)
Route.get('/posts/{post}', () => 'post').name('posts.show')
Route.get('/embedded', () => view('embedded'))
Route.get('/uploads', ProfilePhoto)
Route.get('/yearly-reports/{year}', YearlyReport)
Route.get('/styled', Styled)
